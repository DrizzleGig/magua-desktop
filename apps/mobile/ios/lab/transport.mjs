// esbuild injects this binding only into the simulator account client.
// The native side owns the loopback address and rejects redirects.
// WKScriptMessageHandler replies can arrive after the account deadline.
// Release the form at abort, even if WebKit never delivers the reply.
export function oneLogin(signal, send) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const cancel = () => reject(signal.reason)
    signal.addEventListener('abort', cancel, {once:true})
    const finish = settle => value => {
      signal.removeEventListener('abort', cancel)
      if (!signal.aborted) settle(value)
    }
    try { Promise.resolve(send()).then(finish(resolve), finish(reject)) }
    catch (error) { finish(reject)(error) }
  })
}

function isLogin(body) {
  if (typeof body !== 'string' || body.length > 2048) return false
  try { return JSON.parse(body)?.action === 'login' }
  catch { return false }
}

export async function fetch(url, request) {
  if (url !== 'magua-lab/account/v1' || request.method !== 'POST' || request.redirect !== 'error') {
    throw Error('模拟器账号请求格式错误')
  }
  request.signal.throwIfAborted()
  const send = () => window.webkit.messageHandlers.maguaLab.postMessage({op:'post', body:request.body})
  let reply
  try {
    reply = isLogin(request.body) ? await oneLogin(request.signal, send) : await send()
    // Private simulator fixture. Suppress one confirmed chat write response,
    // after the service has committed. No payload is stored or replayed here.
    if (window.maguaLoseChatAck === true && reply.status === 200 && window.webkit.messageHandlers.magua31) {
      const fields = JSON.parse(request.body)
      if (fields.action === 'syncRoleplay' && fields.data) {
        window.maguaLoseChatAck = 'withheld'
        throw Error('联测服务不可用')
      }
    }
    if (window.maguaHoldOnePeerRead === true && reply.status === 200 && isShelfRead(request.body)) {
      window.maguaHoldOnePeerRead = 'withheld'
      throw Error('联测服务不可用')
    }
  } catch (error) {
    // A lost response to a read can interrupt peer verification after the
    // phone has already committed. Never replay a mutation or an HTTP error.
    request.signal.throwIfAborted()
    if ((error?.message ?? error) === 'MAGUA_LAB_LOGIN_TIMEOUT' && isLogin(request.body)) {
      throw new DOMException('登录超时', 'TimeoutError')
    }
    if ((error?.message ?? error) !== '联测服务不可用') throw error
    // The private account host owns recovery in batch 33. Signal transport
    // loss exactly once so it can re-read the current identity and shelf.
    if (window.webkit.messageHandlers.magua31) throw new TypeError('联测服务不可用')
    if (!isShelfRead(request.body)) throw error
    await new Promise(done=>setTimeout(done,220))
    request.signal.throwIfAborted()
    reply = await send()
  }
  request.signal.throwIfAborted()
  return new Response(reply.body, {status:reply.status,headers:{'Content-Type':'application/json'}})
}

function isShelfRead(body) {
  if (typeof body !== 'string' || body.length > 65536) return false
  let data
  try { data = JSON.parse(body) } catch { return false }
  if (data?.mode !== 'novel' || !Number.isSafeInteger(data.base) || data.base < 0 || !data.token) return false
  const fields = ['action','token','mode','base','large','pages','delta']
  switch (data.action) {
    // Older, whole-shelf peers probe the current revision without data.
    // Allow only that exact read envelope, never a write or a chat request.
    case 'sync':
      return typeof data.token === 'string' && Object.keys(data).length === 4 &&
        Object.keys(data).every(k=>['action','token','mode','base'].includes(k))
    case 'syncNovel': fields.push('inspect'); break
    case 'novelHave': break
    case 'novelRead': fields.push('keys','offset'); break
    case 'novelParts': fields.push('keys'); break
    default: return false
  }
  return Object.keys(data).every(key=>fields.includes(key))
}
