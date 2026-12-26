// Standalone service. Bind loopback only. Production ingress must terminate HTTPS.
import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {scrypt,randomBytes,randomUUID,createHash,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'

const derive=promisify(scrypt)
const hash=value=>createHash('sha256').update(value).digest('hex')
const nonce=()=>randomBytes(32).toString('base64url')
const origins=new Set(['https://maguanovel.com','https://appassets.androidplatform.net','null'])
const maxBody=11500000
function ensure(ok,status=400){if(!ok)throw Object.assign(Error(),{status})}
// One sealed index and its live ciphertexts share the existing SQLite row.
// A failed compare-and-swap cannot publish a partial chapter list.
const maxParts=8192
const tagPattern=/^[A-Za-z0-9+/]{43}=$/
const sealed=value=>typeof value==='string'&&value.length>38&&value.length<11200000&&/^[A-Za-z0-9+/]+=*$/.test(value)
const tagOf=data=>createHash('sha256').update(JSON.stringify(data)).digest('base64')

function chapterSet(parts,previous){
 ensure(Array.isArray(parts)&&parts.length<=maxParts)
 const live=Object.create(null)
 let bytes=0
 for(const entry of parts){
   ensure(Array.isArray(entry)&&(entry.length===1||entry.length===2))
   const [key,cipher]=entry
   ensure(typeof key==='string'&&tagPattern.test(key)&&!Object.hasOwn(live,key))
   if(entry.length===2){
     ensure(sealed(cipher)&&tagOf(cipher)===key)
     live[key]=cipher
   }else{
     ensure(previous&&Object.hasOwn(previous,key),409)
     live[key]=previous[key]
   }
   bytes+=live[key].length
   ensure(bytes<=12582912,413)
 }
 return live
}

function fetchChapters(keys,parts,rev){
 ensure(Array.isArray(keys)&&keys.length>0&&keys.length<=maxParts)
 const found=Object.create(null)
 for(const key of keys){
   ensure(typeof key==='string'&&tagPattern.test(key)&&!Object.hasOwn(found,key))
   ensure(Object.hasOwn(parts,key),409)
   found[key]=parts[key]
 }
 return {rev,parts:found}
}

export function service(path,{signup=false,quota=100,proxy=false,chapters=false}={}){
 const db=new DatabaseSync(path)
 db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;')
 db.exec('CREATE TABLE IF NOT EXISTS accounts (name TEXT PRIMARY KEY, uid TEXT UNIQUE, salt TEXT, verifier BLOB);'+
  'CREATE TABLE IF NOT EXISTS tickets (digest TEXT PRIMARY KEY, uid TEXT, expires INTEGER);'+
  'CREATE TABLE IF NOT EXISTS vaults (uid TEXT, mode TEXT, rev INTEGER, data TEXT, PRIMARY KEY(uid,mode));')
 const one=(sql,...args)=>db.prepare(sql).get(...args)
 const run=(sql,...args)=>db.prepare(sql).run(...args)
 const counters=new Map()
 let hashing=0,active=0
 function throttle(key,limit){
   const minute=Math.floor(Date.now()/60000)
   if(counters.get(key)?.minute!==minute)counters.set(key,{minute,count:0})
   ensure(++counters.get(key).count<=limit,429)
   if(counters.size>5000)for(const [k,v] of counters)if(v.minute!==minute)counters.delete(k)
 }
 // Only a server operator can opt an unmigrated shelf into split writes.
 // Existing split shelves remain readable across a rollout pause.
 function splitVault(uid){
   return !!one("SELECT 1 AS yes FROM vaults WHERE uid=? AND mode='novel' AND substr(data,1,1)='{'",uid)
 }
 function novelRequest(b,uid){
   ensure(b.mode==='novel'&&Number.isSafeInteger(b.base)&&b.base>=0)
   // An unchanged library can be polled without loading the chapter payload.
   if(b.action==='syncNovel'&&b.data===undefined&&!b.inspect){
     const current=one("SELECT rev FROM vaults WHERE uid=? AND mode='novel'",uid)?.rev||0
     if(b.base===current){
       if(!chapters&&!splitVault(uid))return {upgradeRequired:'novel'}
       return {rev:current}
     }
   }
   const row=one("SELECT rev,data FROM vaults WHERE uid=? AND mode='novel'",uid)
   const rev=row?.rev||0
   const saved=row?.data.startsWith('{')?JSON.parse(row.data):null
   if(!saved&&!chapters)return {upgradeRequired:'novel'}
   if(b.action==='novelParts'){
     ensure(saved&&rev===b.base&&b.data===undefined,409)
     return fetchChapters(b.keys,saved.parts,rev)
   }
   if(b.base!==rev){
     ensure(b.base<rev,409)
     if(!saved)return row
     const result={rev,novelSync:2,data:saved.head}
     if(b.base<saved.since)result.index=saved.index
     return result
   }
   if(b.data===undefined){
     if(saved&&b.inspect===true)return {rev,novelSync:2,data:saved.head}
     if(row&&b.inspect===true)return {rev,novelSync:1,data:row.data}
     return {rev}
   }
   ensure(!b.inspect&&sealed(b.data)&&b.data.length<=3000000)
   let value
   if(b.index===undefined){
     // A locator cannot replace a chapter or establish a new shelf.
     ensure(saved&&Array.isArray(b.parts)&&!b.parts.length)
     value={...saved,head:b.data}
   }else{
     ensure(sealed(b.index)&&b.index.length<=3000000)
     const parts=chapterSet(b.parts,saved?.parts)
     value={head:b.data,index:b.index,since:rev+1,parts}
   }
   const encoded=JSON.stringify(value)
   ensure(encoded.length<=16*1024*1024,413)
   const r=run("INSERT INTO vaults VALUES(?,'novel',?,?) ON CONFLICT(uid,mode) DO UPDATE SET rev=excluded.rev,data=excluded.data WHERE vaults.rev=?",uid,rev+1,encoded,rev)
   ensure(r.changes===1,409)
   return {rev:rev+1}
 }
 async function dispatch(b,ip){
   if(b.action==='availability'){
     const state={protocol:'magua-account-v1',signup:signup&&one('SELECT count(*) AS n FROM accounts').n<quota}
     if(b.roleplaySync===2)state.roleplaySync=2
     return state
   }
   if(['register','login'].includes(b.action)){
     ensure(typeof b.name==='string'&&/^[a-z0-9_]{4,32}$/.test(b.name))
     ensure(typeof b.password==='string'&&b.password.length>=12&&b.password.length<=128)
     throttle('auth'+ip,16);throttle('name'+b.name,10)
     const create=b.action==='register'
     if(create)ensure(signup,403)
     const found=one('SELECT * FROM accounts WHERE name=?',b.name)
     const salt=found?.salt||nonce()
     ensure(hashing<2,429)
     hashing++
     let proof
     try{proof=await derive(b.password,salt,32,{N:131072,r:8,p:1,maxmem:176*1024*1024})}
     finally{hashing--}
     const uid=found?.uid||randomUUID()
     if(create){
       ensure(!found,409)
       ensure(one('SELECT count(*) AS n FROM accounts').n<quota,429)
       ensure(run('INSERT OR IGNORE INTO accounts VALUES(?,?,?,?)',b.name,uid,salt,proof).changes,409)
     }else ensure(found&&timingSafeEqual(proof,found.verifier),401)
     const token=nonce()
     run('DELETE FROM tickets WHERE expires<=?',Date.now())
     run('INSERT INTO tickets VALUES (?,?,?)',hash(token),uid,Date.now()+7*86400000)
     if(chapters||splitVault(uid))return {uid,token,salt,novelSync:2}
     return {uid,token,salt}
   }
   ensure(typeof b.token==='string'&&b.token.length===43,401)
   const digest=hash(b.token)
   const uid=one('SELECT uid FROM tickets WHERE digest=? AND expires>?',digest,Date.now())?.uid
   ensure(uid,401)
   if(b.action==='logout'){run('DELETE FROM tickets WHERE digest=?',digest);return {}}
   if(b.action==='revokeOthers'){
     run('DELETE FROM tickets WHERE uid=? AND digest<>?',uid,digest)
     return {}
   }
   // A v1 reader can fork the conversation as soon as it receives a
   // conflicting revision. Reject before returning even the encrypted vault.
   if(b.action==='sync'&&b.mode==='roleplay')return {upgradeRequired:true}
   if(b.action==='syncNovel'||b.action==='novelParts')return novelRequest(b,uid)
   const novel=b.action==='sync'&&b.mode==='novel'
   if(novel&&splitVault(uid))return {upgradeRequired:'novel'}
   const chat=b.action==='syncRoleplay'&&b.mode==='roleplay'
   ensure((novel||chat)&&Number.isSafeInteger(b.base)&&b.base>=0)
   const current=one('SELECT rev FROM vaults WHERE uid=? AND mode=?',uid,b.mode)?.rev||0
   if(current!==b.base){
     ensure(current>b.base,409)
     return one('SELECT rev,data FROM vaults WHERE uid=? AND mode=?',uid,b.mode)
   }
   if(b.data===undefined)return {rev:current}
   ensure(typeof b.data==='string'&&b.data.length>38&&b.data.length<11200000&&/^[A-Za-z0-9+/=]+$/.test(b.data))
   const r=run("INSERT INTO vaults VALUES(?,?,?,?) ON CONFLICT(uid,mode) DO UPDATE SET rev=excluded.rev,data=excluded.data WHERE vaults.rev=? AND substr(vaults.data,1,1)<>'{'",uid,b.mode,current+1,b.data,current)
   ensure(r.changes===1,409)
   return {rev:current+1}
 }
 const server=createServer({requestTimeout:30000,headersTimeout:10000},async(req,res)=>{
   res.setHeader('Cache-Control','no-store')
   res.setHeader('Content-Type','application/json')
   res.setHeader('X-Content-Type-Options','nosniff')
   if(++active>12){active--;res.writeHead(503).end('{}');return}
   try{
     ensure(req.url==='/account/v1',404)
     const origin=req.headers.origin
     if(origin){
       ensure(origins.has(origin),403)
       res.setHeader('Vary','Origin')
       res.setHeader('Access-Control-Allow-Origin',origin)
       res.setHeader('Access-Control-Allow-Headers','Content-Type')
       res.setHeader('Access-Control-Allow-Methods','POST')
     }
     if(req.method==='OPTIONS'){res.writeHead(204).end();return}
     ensure(req.method==='POST'&&req.headers['content-type']==='application/json')
     const ip=proxy?req.headers['x-real-ip']:req.socket.remoteAddress
     ensure(typeof ip==='string'&&ip.length<=64)
     throttle(ip,240)
     let n=0
     const chunks=[]
     ensure(Number(req.headers['content-length']||0)<=maxBody,413)
     for await(const bytes of req){n+=bytes.length;ensure(n<=maxBody,413);chunks.push(bytes)}
     let data
     try{data=JSON.parse(Buffer.concat(chunks).toString())}catch{ensure(false)}
     ensure(data&&typeof data==='object')
     const result=await dispatch(data,ip)
     if(result.upgradeRequired){
       const code=result.upgradeRequired==='novel'?'NOVEL_UPGRADE_REQUIRED':'ROLEPLAY_UPGRADE_REQUIRED'
       res.writeHead(426).end(JSON.stringify({code}))
       return
     }
     res.end(JSON.stringify(result))
   }catch(e){res.writeHead(e.status||500).end('{}')}
   finally{active--}
 })
 server.once('close',()=>db.close())
 return server
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 process.umask(0o077)
 if(!process.env.MAGUA_ACCOUNT_DB)throw Error('Specify a dedicated MAGUA_ACCOUNT_DB')
 const server=service(process.env.MAGUA_ACCOUNT_DB,{signup:process.env.MAGUA_SIGNUP==='yes',proxy:process.env.MAGUA_PROXY==='yes',chapters:process.env.MAGUA_NOVEL_CHAPTERS==='yes'})
 server.listen(43129,'127.0.0.1')
}
