// Use local voices only. There is no cloud fallback or microphone permission request on page load.
let running,control,recognizer,native
export const android=window.MaguaNative?.localReader?.()===true
window.speechSynthesis?.getVoices()
window.addEventListener('pagehide',stop)
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
export function stop(){
 if(recognizer){const old=recognizer;recognizer=null;old.abort()}
 if(native){const send=native;native=null;void send('stopLocal').catch(()=>{})}
 if(running){running=null;window.speechSynthesis.cancel()}
 if(control){control.textContent='朗读';control=null}
}
export function read(text,button,notify,call){
 const cancel=!!running||!!native
 stop()
 if(cancel)return
 if(!text?.trim())throw Error('先写一段正文，或选择要听的文字')
 if(android){
   control=button;button.textContent='停止';native=call
   void call('readLocal',{text}).catch(e=>notify(e.message)).finally(()=>{
     if(control===button){native=null;control=null;button.textContent='朗读'}
   })
   return
 }
 const engine=window.speechSynthesis
 const voices=engine?.getVoices().filter(v=>v.localService)??[]
 let voice=voices.find(v=>/^zh[-_](cn|hans)/i.test(v.lang))
 if(!voice&&window.MaguaNative?.macOS){
   voice=voices.find(v=>/^(?:cmn(?:[-_]|$)|zh(?:$|[-_](?:tw|hant)(?:[-_]|$)))/i.test(v.lang))
 }
 if(!voice)throw Error('这台设备没有可用的本地中文朗读声音。请检查系统语音设置。')
 const queue=text.trim().match(/[\s\S]{1,150}(?:[，。！？；\n]|$)|[\s\S]{1,150}/gu)
 control=button
 control.textContent='停止'
 const speak=()=>{
   if(!queue.length){stop();return}
   const utterance=new SpeechSynthesisUtterance(queue.shift())
   running=utterance
   utterance.lang=voice.lang
   utterance.voice=voice
   utterance.onend=()=>{if(running===utterance)speak()}
   utterance.onerror=()=>{if(running===utterance){stop();notify('系统无法朗读，请检查本机语音设置')}}
   engine.speak(utterance)
 }
 speak()
}
export function dictation(field,notify){
 const Speech=window.SpeechRecognition||window.webkitSpeechRecognition
 if(window.MaguaNative?.macOS&&(!Speech||!('processLocally' in Speech.prototype))){
   field.focus()
   throw Error('请在 Mac 系统设置的「键盘」中开启听写，使用其中设置的快捷键输入。')
 }
 if(!Speech||!('processLocally' in Speech.prototype))throw Error('当前环境不支持本地识别。可在系统键盘上点麦克风输入，Windows 也可用 Win + H。')
 stop()
 const listener=new Speech()
 recognizer=listener
 listener.onend=()=>{if(recognizer===listener)recognizer=null}
 listener.processLocally=true
 listener.lang='zh-CN'
 listener.interimResults=false
 const from=field.selectionStart,to=field.selectionEnd,before=field.value
 listener.onresult=e=>{
   if(recognizer!==listener)return
   if(!field.isConnected||field.value!==before){notify('输入内容已改变，本次听写未写入');return}
   const value=e.results[0][0].transcript
   field.setRangeText(value,from,to,'end')
   field.dispatchEvent(new Event('input',{bubbles:true,composed:true}))
   field.focus()
 }
 listener.onerror=()=>recognizer===listener&&notify('本地听写不可用，请检查中文语音包和麦克风权限，或使用系统键盘听写')
 listener.start()
}
