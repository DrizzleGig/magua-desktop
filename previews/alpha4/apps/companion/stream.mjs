/** Only complete, normally stopped text responses may become session history. */
export async function readCompletion(body,emit){
  let unfinished='',total=0,answer='',stopped=false
  for await(const block of body.pipeThrough(new TextDecoderStream('utf-8',{fatal:true}))){
    total+=block.length
    if(total>2_000_000)throw Error('Response too large')
    const lines=(unfinished+block).split('\n')
    unfinished=lines.pop()
    for(const line of lines){
      if(!line.startsWith('data:'))continue
      const raw=line.slice(5).trim()
      if(raw==='[DONE]'){
        if(!stopped||!answer.trim())throw Error('Incomplete message')
        return answer
      }
      const event=JSON.parse(raw)
      if(event.error)throw Error('Provider error')
      const choice=event.choices?.[0]
      if(!choice)continue
      if(stopped||choice.finish_reason!=null&&choice.finish_reason!=='stop')throw Error('Unexpected finish')
      const text=choice.delta?.content
      if(text){
        if(typeof text!=='string'||answer.length+text.length>12000)throw Error('Invalid chunk')
        answer+=text
        emit(text)
      }
      if(choice.finish_reason==='stop')stopped=true
    }
  }
  throw Error('Unexpected end of stream')
}
