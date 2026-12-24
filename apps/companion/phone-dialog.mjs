// Keep display and local history on the answer channel. User messages never pass through this filter.
export function visibleAnswer(value,streaming=false){
  let raw=String(value??'')
  const tag=/<(\/?)(think|thinking|analysis|reasoning|reasoning_content)(?:\s[^<>]*)?>/gi
  const parts=[]
  let depth=0,offset=0
  for(const m of raw.matchAll(tag)){
    if(!depth)parts.push(raw.slice(offset,m.index))
    depth=m[1]?Math.max(0,depth-1):depth+1
    offset=m.index+m[0].length
  }
  if(!depth)parts.push(raw.slice(offset))
  let answer=parts.join('').trimStart()
  if(streaming)answer=answer.replace(/<[^>]*$/,'')
  return answer
}

// A small, escaped subset. No remote images or untrusted interactive markup.
export function replyMarkup(text,esc){
  const inline=s=>esc(s).replace(/\*\*([^\n*]{1,240})\*\*/g,'<strong>$1</strong>')
  let code=false
  return text.split('\n').map(line=>{
    if(/^\s*```/.test(line)){code=!code;return code?'<pre><code>':'</code></pre>'}
    if(code)return esc(line)+'\n'
    if(/^#{1,4} /.test(line))return '<strong class="lead">'+inline(line.replace(/^#+ /,''))+'</strong>'
    return inline(line.replace(/^\s*[-*] /,'• '))
  }).join('\n')+(code?'</code></pre>':'')
}
