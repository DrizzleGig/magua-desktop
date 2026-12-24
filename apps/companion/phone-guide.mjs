// Observe only the presence of Magua controls. Never read a field, submit, or capture a screen.
const routes={
  write:[
    ['phone:continue','点「接着写」打开上次的章节。'],
    ['new','选一本书，或新建作品。'],
    ['#title','填好书名，点「开始」。'],
    ['#page','在这里写第一句，麻瓜会自动保存。'],
    ['#bookQuestion','在这里讨论本章。发送前可以核对资料。']
  ],
  chat:[
    ['phone:lastChat','点「接着聊」，打开最近的聊天。'],
    ['@card','可以手写，也可以从文件导入人设。'],
    ['#cardName','填名字与性格，检查后点「添加并聊天」。'],
    ['#draft','在这里聊天。点已有的消息可以引用回复。'],
    ['@pace','这里可以设置接话次数，或随时暂停。']
  ],
  settings:[
    ['phone:settings','打开设置。'],
    ['phone:profile','点「我的聊天资料」更换昵称或头像。'],
    ['#myName','在这里填昵称，确认后保存。']
  ],
  account:[
    ['cloud:devices','打开账号与同步，查看这台设备的连接状态。'],
    ['cloud:login','自己填写账号和密码，核对后再登录。']
  ],
  tools:[
    ['phone:tools','打开手机助手。'],
    ['phone:routine','试试写作计时和改稿日程，只会先预览。'],
    ['phone:advance','检查顺序，再查看第一步。'],
    ['#minutes','核对时长。交给时钟后，回来检查结果再继续。']
  ]
}

export function phoneGuide(screen,modal){
  let route,index=0,marked,banner,host
  function clear(){
    marked?.classList.remove('walkMark')
    marked=undefined
    banner?.remove()
    banner=undefined
  }
  function end(){
    clear()
    route=undefined
    window.removeEventListener('resize',place)
    window.removeEventListener('scroll',place,true)
  }
  function place(){
    if(!marked||!banner)return
    const box=marked.getBoundingClientRect()
    banner.classList.toggle('atTop',box.top+box.height/2>innerHeight/2)
  }
  function update(){
    if(!route)return
    const chat=document.querySelector('.handsetChat')?.shadowRoot
    const overlay=chat?.querySelector('#overlay')
    host=chat||screen
    if(overlay?.open)host=overlay
    if(modal.open)host=modal
    // A resumed book or existing friend skips creation screens.
    let match
    for(let i=index;i<route.length;i++){
      const [key]=route[i]
      let selector='[data-do="'+key+'"]'
      if(key.startsWith('#'))selector=key
      if(key.startsWith('@'))selector='[data-act="'+key.slice(1)+'"]'
      const el=host.querySelector(selector)
      if(el){match=el;index=i;break}
    }
    if(!match)return end()
    if(marked===match&&banner?.isConnected)return
    clear()
    marked=match
    const [key,hint]=route[index]
    const last=index===route.length-1
    const manual=['#page','#draft'].includes(key)&&!last
    banner=document.createElement('div')
    banner.className='walkHint'
    banner.innerHTML='<span role="status"></span>'+(manual?'<button type="button" class="walkNext">下一步</button>':'')+'<button type="button" class="walkExit">结束</button>'
    banner.querySelector('span').textContent=(index+1)+' / '+route.length+'　'+hint
    banner.addEventListener('click',event=>{
      event.stopPropagation()
      if(event.target.closest('.walkNext')){index++;update()}
      else if(event.target.closest('.walkExit'))end()
    })
    marked.classList.add('walkMark')
    const layer=host===screen?document.body:host
    layer.appendChild(banner)
    marked.scrollIntoView({block:'center',inline:'nearest'})
    place()
  }
  return {
    start(topic){
      end()
      route=routes[topic]
      index=0
      window.addEventListener('resize',place)
      window.addEventListener('scroll',place,true)
      update()
    },
    update,
    back(){if(!route)return false;end();return true},
    end
  }
}
