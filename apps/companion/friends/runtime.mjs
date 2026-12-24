// Only the isolated preview uses these upstream modules. Never load an installed Magua profile.
import {createUserMessage,extractTextContent} from '@deepseek-ai/dsh-llm/message.ts'
import {BlockAssembler} from '@deepseek-ai/dsh-llm/assembler.ts'
import {SessionSeq,SESSION_FORMAT_VERSION} from '@deepseek-ai/dsh-session/types.ts'
import {encodeSeqRanges,decodeSeqRanges} from '@deepseek-ai/dsh-session/seq-ranges.ts'

export const runtime={version:DSH_PREVIEW_VERSION,format:SESSION_FORMAT_VERSION,model:'deepseek-flash'}

/** Normalize through the rc.4 message types and keep only visible text and a stable ID. */
export function append(room,author,value,stream) {
  if(room.messages.length>=2000)throw Error('本段聊天已满，请先备份，换一段对话再继续')
  if(typeof value!=='string'||!value.trim()||value.length>12000)throw Error('消息为空或超过 12000 字，已保留原对话')
  const text=value.trim()
  let event
  if(author==='self') {
    event=createUserMessage({content:[{type:'text',text}],source:{kind:'user'}})
  }else{
    if(!room.members.includes(author))throw Error('角色不在这段聊天里')
    if(!stream)throw Error('未收到会话分片')
    event=stream.finish()
    if(extractTextContent(event.content).trim()!==text)throw Error('回复分片不完整，请重试')
  }
  const visible=extractTextContent(event.content)
  if(!visible)throw Error('没有收到文字回复')
  room.messages.push([author,visible,event.id.replaceAll('-','')])
  room.time=new Date().toTimeString().slice(0,5)
  room.changed=Date.now()
}

/** Keep partial output in memory until the native bridge also confirms normal completion. */
export function liveReply(show){
  const blocks=new BlockAssembler()
  return {
    push(text){
      if(!text)return
      blocks.push({type:'text-delta',index:0,text})
      show(extractTextContent(blocks.blocks()))
    },
    finish(){
      blocks.push({type:'finish',reason:{kind:'stop'}})
      return blocks.message({provider:'deepseek',model:runtime.model})
    }
  }
}

/** Store which prior turns informed each reply, separately from text sent to the provider. */
export function provenance(room) {
  return encodeSeqRanges(room.messages.slice(-24).map((_,i,items)=>SessionSeq(room.messages.length-items.length+i+1)))
}
export function replay(room,range) {
  return decodeSeqRanges(range,24).map(n=>{
    if(!room.messages[n-1])throw Error('会话已发生变化，请重新查看')
    return room.messages[n-1]
  })
}
