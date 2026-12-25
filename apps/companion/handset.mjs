import {recoveredPlan} from './phone-local.mjs'
// Native phones only. Classify commands written by the author, never model output or manuscript content.
const digits = '零一二三四五六七八九'
function chineseTime(n) {
  const value = n.replaceAll('两','二')
  if (value.length===1 && value!=='十') return digits.indexOf(value)
  const ten=value.match(/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/)
  return ten ? (ten[1] ? digits.indexOf(ten[1]) : 1)*10+digits.indexOf(ten[2]) : n
}

// Only a result for the exact confirmed expression can advance the plan.
export function verifiedCalculation(action,receipt){
  const {task,expression}=action
  if(typeof expression!=='string'||typeof receipt!=='string')return
  if(task==='unitGuide'&&/^[1-9]\d{0,1}$/u.test(expression)){
    const seconds=Number(expression)*3600
    if(receipt==='unit:'+expression+'='+seconds)return expression+' 小时 = '+seconds+' 秒'
    return
  }
  if(task!=='mathGuide')return
  const match=/^([1-9]\d{0,2})([+×])([1-9]\d{0,2})$/u.exec(expression)
  if(!match)return
  const a=Number(match[1]),b=Number(match[3])
  const result=match[2]==='+'?a+b:a*b
  if(receipt==='math:'+expression+'='+result)return expression+' = '+result
}

export function planCommand(raw, now = new Date()) {
  if (typeof raw!=='string' || raw.length>120 || /[\r\n]/.test(raw)) return null
  const line = raw.normalize('NFKC').trim().replace(/^(?:麻瓜,?\s*)?(?:请\s*)?(?:帮我|给我|为我)?\s*/, '').replace(/[。!]+$/, '').trim()
  const map=line.match(/^(?:地图搜(?:索|(?!索))|查地图|导航到|带我去)\s*(.{1,80})$/)
  if(map&&map[1].trim())return {task:'map',query:map[1].trim(),route:/^(导航到|带我去)/.test(line)}
  const web=line.match(/^(?:用浏览器(?:搜索|查找)|网页搜(?:索|(?!索)))\s*(.{1,80})$/)
  if(web&&web[1].trim())return {task:'web',query:web[1].trim()}
  const to=line.match(/^(?:把)?(?:选段|选中文字|这段文字)分享(?:到|给)\s*([^，,。；;/:]{1,40})$/)
  if(to&&to[1].trim())return {task:'share',app:to[1].trim()}
  const search = line.match(/^在\s*([^，,。；;/:]{1,40}?)\s*(?:里面|里|中)?\s*(?:搜索|查找|搜一下)\s*(.{1,80})$/)
  if (search && search[1].trim() && search[2].trim()) return {task:'search',app:search[1].trim(),query:search[2].trim()}
  const open = line.match(/^(?:打开|启动)\s*([^，,。；;\n]{1,40})$/)
  if (open && !/然后|并且|并发|再发|并打|[/:]/.test(open[1])) return {task:'open', app:open[1].trim()}
  const instruction = line.replace(/[零一二两三四五六七八九十]+(?=\s*(?:分|点|时))/, chineseTime)
  const timer = instruction.match(/^(?:设置|开始|定|设|来)?(?:个|一个)?\s*(?:写作|专注|码字|倒计时|计时)?\s*(\d{1,3})\s*分(?:钟)?(?:的)?(?:专注|写作|码字)?(?:倒计时|计时器?|番茄钟|后提醒我(?:休息|停笔)?)?$/)
  if (timer) return {task:'timer', minutes:Number(timer[1])}
  if (/^分享(?:选中(?:的)?|这段)(?:文字|正文|选段)?$|^分享选段$/.test(line)) return {task:'share'}
  const event = instruction.match(/^(今天|明天|后天)?\s*(早上|上午|中午|下午|晚上)?\s*(\d{1,2})\s*(?::(\d{2})|[点时](?:(\d{1,2})分?|(半))?)\s*(.*)$/)
  if (!event) return null
  const title = event[7].replace(/^(?:提醒我|提醒|安排)\s*/,'').trim()
  if (!title || title.length>80 || /^\d|^[:分]/.test(title)) return null
  let hour = Number(event[3])
  const minute = event[6] ? 30 : Number(event[4] || event[5] || 0)
  if (hour > 23 || minute > 59 || (event[2] && (hour<1 || hour>12))) return null
  if (event[2]==='晚上' && hour===12) return null
  if (['下午','晚上'].includes(event[2]) && hour < 12) hour += 12
  if (event[2]==='中午' && hour<=3) hour += 12
  const date = new Date(now)
  date.setDate(date.getDate() + ({明天:1, 后天:2}[event[1]] || 0))
  date.setHours(hour, minute, 0, 0)
  return {task:'calendar', date, title}
}

const lookups={
  noteGuide:['Fossify Notes','查当前便签','仅在搜索框输入。在本机读当前便签的可见文本，核对匹配次数，不编辑正文。'],
  agendaGuide:['Fossify Calendar','查日程','仅在搜索框输入，核对结果列表里当前可见的标题，不打开或修改日程。'],
  folderGuide:['Material Files','定位文件夹','只核对内部共享存储根目录的名称，最多翻四页，不打开文件。遇到权限提示可取消，再点继续。'],
  contactGuide:['Fossify Contacts','查联系人','仅在通讯录的空搜索框输入姓名，核对可见姓名。不会打开联系人详情、拨号或发送消息。'],
  albumGuide:['Fossify Gallery','找相册','只核对相册列表的名称，最多翻四页。不会打开相册或读取照片。'],
  habitGuide:['Loop Habit Tracker','找习惯','在习惯首页按全名查找，最多翻四页。不会点选、打卡或更改习惯。']
}
const folders={下载:'Download',文档:'Documents',图片:'Pictures',视频:'Movies',音乐:'Music',播客:'Podcasts',录音:'Recordings',铃声:'Ringtones',相机:'DCIM'}
const localPattern=/^(?:请)?(?:帮我)?(?:用|在)\s*(?:Fossify\s*)?(当前便签|便签|笔记|Notes|日历|Calendar|通讯录|联系人|Contacts|相册|图库|Gallery|习惯清单|习惯|Loop(?: Habit Tracker)?|文件管理器|Material\s*Files)\s*(?:中|里)?\s*(?:搜索|搜一下|搜|查找|查一下|查|定位|找一下|找)\s*(.*)$/iu
function localAction(command,guides){
  const match=command.match(localPattern)
  if(!match)return
  const task=/便签|笔记|Notes/iu.test(match[1])?'noteGuide':/日历|Calendar/iu.test(match[1])?'agendaGuide':
    /通讯录|联系人|Contacts/iu.test(match[1])?'contactGuide':/相册|图库|Gallery/iu.test(match[1])?'albumGuide':
    /习惯|Loop/iu.test(match[1])?'habitGuide':'folderGuide'
  let query=match[2].trim()
  if(task==='folderGuide'){
    query=query.replace(/文件夹$/u,'').trim()
    query=Object.hasOwn(folders,query)?folders[query]:Object.values(folders).find(name=>name.toLowerCase()===query.toLowerCase())
    if(!query)return null
  }
  if(!/^[a-zA-Z0-9\p{Script=Han}][a-zA-Z0-9\p{Script=Han} _-]{0,31}$/u.test(query)||query.length>32||/并|再发|转发|删除|上传|付款|密码|验证码|登录码|口令|密钥|\d{6}/u.test(query))return null
  if(['contactGuide','albumGuide','habitGuide'].includes(task)){
    if(!guides[task]||/拨|电话|发短信|发消息|打卡|打开|移除|修改|编辑|发送|号码|分享|导出|收藏|新建|标记/u.test(query))return null
    if(task==='contactGuide'&&!/^[a-zA-Z\p{Script=Han}][a-zA-Z\p{Script=Han} -]*$/u.test(query))return null
  }
  // Legacy phones can still preview a normal search after input validation.
  if(!guides[task])return
  return {task,query}
}

// A refused lookup still belongs to the phone assistant. Never send it to chat as a fallback.
export function localLookupIntent(text){
  return typeof text==='string'&&text.split(/[，,、；;\r\n]|然后|接着|最后|再(?=用|在)/u)
    .some(part=>localPattern.test(part.trim().replace(/^(?:麻瓜[，,]?)?\s*(?:请)?(?:帮我)?(?:先|再)?/u,'')))
}

export function planSteps(raw,now=new Date(),findCity,guides={}){
  if(typeof raw!=='string'||raw.length>240||/[\r\n]/.test(raw))return null
  const parts=raw.trim().replace(/^(?:麻瓜[，,]?)?\s*(?:请)?(?:帮我)?先/,'').split(/\s*(?:[，,、；;]\s*(?:然后|接着|再|最后)?|然后|接着|最后|再(?=打开|在|分享|计时|专注|明天|后天))\s*/)
  if(parts.length>4||parts.some(v=>!v.trim()))return null
  const tasks=parts.map(part=>{
    const command=part.trim().replace(/^(?:帮我)?(?:查一下|查查|查|看看|查询)/u,'').replace(/[？?。]$/u,'').trim()
    const lookup=localAction(command,guides)
    if(lookup!==undefined)return lookup
    const math=guides.math&&command.match(/^(?:请)?(?:帮我)?(?:用|在)\s*OpenCalc\s*(?:算一下|计算|算)\s*([1-9]\d{0,2})\s*(加上?|乘以?|[+×*])\s*([1-9]\d{0,2})$/iu)
    if(math)return {task:'mathGuide',expression:math[1]+(/^[加+]/u.test(math[2])?'+':'×')+math[3]}
    const time=guides.units&&command.match(/^(?:请)?(?:帮我)?(?:用|在)\s*Fossify\s*(?:把|将)?\s*([1-9]\d?)\s*小时(?:换算成|换成|转成|是多少|等于多少)秒$/iu)
    if(time)return {task:'unitGuide',expression:time[1]}
    if(guides.display&&/^(?:自动息屏时间|屏幕超时(?:时间)?|多久自动息屏)$/u.test(command))return {task:'displayGuide'}
    if(guides.display&&/^(?:当前)?屏幕亮度(?:是多少)?$/u.test(command))return {task:'brightnessGuide'}
    const pier=guides.boat&&command.match(/^([东西南北]岸)渡口(?:的)?(?:班次|下一班船?)$/u)
    if(pier)return {task:'boatGuide',shore:pier[1]}
    const city=findCity?.(part)
    return city?{task:'cityGuide',city}:planCommand(part,now)
  })
  if(tasks.some(item=>!item||item.minutes<1||item.minutes>180))return null
  return tasks
}
function summary(action){
  if(Object.hasOwn(lookups,action.task))return lookups[action.task][1]+'「'+action.query+'」'
  if(action.task==='mathGuide')return '用 OpenCalc 算 '+action.expression
  if(action.task==='unitGuide')return '用 Fossify 把 '+action.expression+' 小时换成秒'
  if(action.task==='boatGuide')return '在 BoatLab 查'+action.shore+'渡口下一班船'
  if(action.task==='displayGuide')return '查看系统的自动息屏时间'
  if(action.task==='brightnessGuide')return '查看当前屏幕亮度'
  if(action.task==='cityGuide')return '在时钟里查 '+action.city+' 的时间'
  if(action.task==='open')return '打开'+action.app
  if(action.task==='search')return '在'+action.app+'搜索「'+action.query+'」'
  if(action.task==='timer')return '专注 '+action.minutes+' 分钟'
  if(action.task==='map')return (action.route?'规划路线至':'地图查找')+action.query
  if(action.task==='web')return '网页搜索「'+action.query+'」'
  if(action.task==='share')return '分享已选文字'+(action.app?'到'+action.app:'')
  return dateValue(action.date)+' '+clockValue(action.date)+' '+action.title
}

const pad = n => String(n).padStart(2,'0')
const dateValue = date => date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate())
const clockValue = date => pad(date.getHours())+':'+pad(date.getMinutes())

// UTC timestamps and folded UTF-8 lines let the user reopen the draft in another calendar.
export function calendarFile({start,minutes,title}, now=Date.now()) {
  const stamp = ms => new Date(ms).toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z')
  const summary = title.replace(/[\\,;]/g, m=>'\\'+m).replace(/\r\n?|\n/g,'\\n')
  let field='SUMMARY:', bytes=field.length
  for (const c of summary) {
    const count = new TextEncoder().encode(c).length
    if (bytes+count>75) { field+='\r\n '; bytes=1 }
    field+=c
    bytes+=count
  }
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Magua//Writing//ZH','BEGIN:VEVENT',
    'UID:'+start+'-'+now+'@magua.local','DTSTAMP:'+stamp(now),'DTSTART:'+stamp(start),
    'DTEND:'+stamp(start+minutes*60000),field,'END:VEVENT','END:VCALENDAR',''].join('\r\n')
}

export function phoneUI({sheet, button, listing, call, esc, flush, close, selection, journal, refreshTasks}) {
  let parent = '', stagedText = '', fromTools = '', previous = ''
  const ios=window.MaguaNative.apple===true
  const iphone=ios&&!!window.maguaIPhone
  // Package/version lookups cross into Android. Nothing on the landing page needs them.
  let clockGuide=false,localTasks=[],daily=[],legacy=[],check=0
  const guides={}
  function detectGuides(){
    if(ios||guides.boat!==undefined)return
    clockGuide=window.MaguaNative.clockGuide?.()===true
    guides.boat=window.MaguaNative.timetableGuide?.()===true
    guides.display=window.MaguaNative.displayGuide?.()===true
    guides.math=window.MaguaNative.mathGuide?.(false)===true
    guides.units=window.MaguaNative.mathGuide?.(true)===true
    localTasks=Object.keys(lookups).filter(task=>window.MaguaNative.localGuide?.(task)===true)
    for(const task of localTasks)guides[task]=true
    daily=['contactGuide','habitGuide','albumGuide'].filter(task=>guides[task])
    legacy=localTasks.filter(task=>!daily.includes(task))
    // Never accept the native receipt of an earlier WebView, even on the same step.
    if(localTasks.length)check=crypto.getRandomValues(new Uint32Array(1))[0]
  }
  const example=(tasks,id)=>tasks.length?button('phone:'+id,tasks.map(t=>lookups[t][1]).join(' · '),'flat'):''
  const cityNames=new Map([['东京','Tokyo'],['伦敦','London'],['巴黎','Paris'],['上海','Shanghai'],['北京','Beijing'],['纽约','New York'],['首尔','Seoul'],['悉尼','Sydney'],['新加坡','Singapore'],['柏林','Berlin']])
  const asCity=text=>{
    if(!clockGuide)return ''
    const m=text.trim().match(/^(?:帮我)?(?:查查|查一下|查询|查|看看)?([\p{Script=Han}A-Za-z -]{1,32}?)(?:当地时间|现在几点(?:了)?|几点了|时间)[？?。]?$/u)
    const city=m?.[1].trim()
    if(!city)return ''
    if(cityNames.has(city))return cityNames.get(city)
    return Array.from(cityNames.values()).find(v=>v.toLowerCase()===city.toLowerCase())||''
  }
  let inspection=null
  let calculation=null
  function lookupSetup(action){
    if(!guides[action.task])throw Error('未找到支持的应用版本')
    requestedCity='';guidedMinutes=0;inspection=null
    calculation=action
    const [app,title,note]=lookups[action.task]
    page(title,'<section class="lookupPreview"><small>'+app+'</small><b>'+esc(action.query)+'</b></section>'+
      '<p>'+note+'</p><div class="guideNotice">本次通过无障碍服务核对，不截图、不上传。已有输入会停下，可暂停或停止。</div>'+
      '<p id="guideStatus" role="status" data-task="'+action.task+'"></p>'+
      button('phone:startLookup','同意并查找','primary')+button('phone:inspectSettings','管理无障碍权限','flat')+
      button('phone:returnTools','返回手机助手','flat'),'tools')
    reportClock()
  }
  function calculatorSetup(action){
    const units=action.task==='unitGuide'
    if(!(units?guides.units:guides.math))throw Error('请检查计算器版本')
    requestedCity='';guidedMinutes=0;inspection=null
    calculation=action
    const note=units?'打开 Fossify Calculator 的单位换算，最多下翻两页找时间。只用默认的小时和秒。':'在 OpenCalc 空白算式中逐键输入，读取预览结果。不会按等号。'
    page(units?'时间换算':'核对算式','<small>'+(units?'Fossify Calculator':'OpenCalc')+'</small>'+
      '<b class="calcPreview">'+esc(units?action.expression+' 小时 → 秒':action.expression)+'</b><p>'+note+'</p>'+
      '<div class="guideNotice">本次使用无障碍服务核对按键和结果。已有输入就停下，可暂停或停止。完成后返回麻瓜查看结果。</div>'+
      '<p id="guideStatus" role="status" data-task="'+action.task+'"></p>'+
      button('phone:startLookup','同意并开始计算','primary')+button('phone:inspectSettings','管理无障碍权限','flat')+
      button('phone:returnTools','返回手机助手','flat'),'tools')
    reportClock()
  }
  function inspectSetup(action){
    const boat=action.task==='boatGuide',brightness=action.task==='brightnessGuide'
    if(!(boat?guides.boat:guides.display))throw Error('此设备没有对应的操作引导')
    requestedCity='';guidedMinutes=0;inspection=null
    const target=boat?'BoatLab · 模拟班次':'系统设置 · 只读'
    const details=boat?
      '<label class="pierChoice">选择渡口<select id="pierInput">'+['北岸','南岸','西岸','东岸'].map(n=>'<option value="'+n+'" '+(n===action.shore?'selected':'')+'>'+n+'渡口</option>').join('')+'</select></label>'+
      '<ol class="steps guideList"><li>在空搜索框填写岸名</li><li>最多翻三页，核对完整站名</li><li>打开唯一匹配的详情，读取下一班时间</li></ol>':
      '<p>打开「显示」页面，只读取「'+(brightness?'亮度':'屏幕超时')+'」一行。不会点选或更改任何设置。</p>'
    page(boat?'查渡口班次':brightness?'查屏幕亮度':'查自动息屏时间','<small>'+target+'</small>'+details+
      '<div class="guideNotice">「麻瓜 · 操作引导」通过无障碍服务核对这次指定的页面。可暂停或停止，离开目标即停，不截图、不上传。</div>'+
      '<p id="guideStatus" role="status" data-task="'+action.task+'"></p>'+
      button('phone:startLookup','同意并开始查找','primary')+button('phone:inspectSettings','管理无障碍权限','flat')+
      button('phone:returnTools','返回手机助手','flat'),'tools')
    reportClock()
  }
  async function requestInspection(settings){
    const status=$('guideStatus'),task=status?.dataset.task
    const local=localTasks.includes(task)
    const calc=(local||['mathGuide','unitGuide'].includes(task))&&task===calculation?.task
    if(!calc&&!(task==='boatGuide'?guides.boat:['displayGuide','brightnessGuide'].includes(task)&&guides.display))throw Error('请重新选择操作')
    let action=task==='boatGuide'?{task,shore:$('pierInput').value}:{task}
    if(calc)action=calculation
    await flush()
    if(!status?.isConnected||document.hidden||$('pierInput')?.value!==action.shore)return
    inspection=settings?null:action
    status.textContent='正在核对目标页面。'
    const result=await call('phoneAction',{...action,settings,...(local?{check:String(++check)}:{})})
    if(!status.isConnected)return
    if(result==='guiding')return
    inspection=null
    if(result==='permission'||result==='settings'){
      status.textContent='请在系统设置中开启「麻瓜 · 操作引导」，返回后再次确认。'
    }else throw Error('未能进入目标。可手动查看。')
  }
  function showInspection(status){
    const result=window.MaguaNative.clockGuideStatus?.()||''
    const action=inspection
    if(!action||result==='guiding')return
    inspection=null
    const boat=action.task==='boatGuide'
    const brightness=action.task==='brightnessGuide'
    const units=action.task==='unitGuide'
    if(localTasks.includes(action.task)){
      const prefix=action.task+':'+check+':'
      const count=result.slice(prefix.length)
      const paged=['folderGuide','albumGuide','habitGuide'].includes(action.task)
      if(result.startsWith(prefix)&&(paged?/^[0-4]$/:/^[1-9]\d{0,4}$/).test(count)){
        const message=action.task==='albumGuide'?'找到同名相册，翻页 '+count+' 次，未打开照片。':
          action.task==='habitGuide'?'找到同名习惯，翻页 '+count+' 次，未打卡。':
          action.task==='contactGuide'?'可见姓名中有 '+count+' 条匹配，未打开详情。':
          paged?'已定位 '+action.query+'，翻页 '+count+' 次，未打开文件。':
          action.task==='noteGuide'?'当前便签中匹配 '+count+' 处，未修改正文。':'可见标题中有 '+count+' 条匹配，未改日程。'
        if(steps.length>1&&steps[step]===action)return proceed(esc(message))
        status.textContent=message
        return
      }
      if(result==='wrongList'){status.textContent='请先回到'+lookups[action.task][0]+' 的主列表，收起搜索和弹窗后重试。';return}
      if(result==='wrongFolder'){status.textContent='请先回到内部共享存储的根目录，再试一次。';return}
      if(result==='tooLong'){status.textContent='这篇便签太长，已停止。请在便签中查看查找结果。';return}
    }else if(units||action.task==='mathGuide'){
      const note=verifiedCalculation(action,result)
      if(note){
        if(steps.length>1&&steps[step]===action)return proceed(esc(note))
        status.textContent=note
        return
      }
      if(result==='units'){status.textContent='单位与小时、秒不符，已停下，未更改单位。';return}
    }else if(result.startsWith(boat?'boat:':brightness?'brightness:':'display:')){
      const value=result.slice(result.indexOf(':')+1)
      const note=boat?action.shore+'渡口 · 下一班 '+value+'（模拟班次）':(brightness?'屏幕亮度':'屏幕超时')+' · '+value+'，未更改设置。'
      if(steps.length>1&&steps[step]?.task===action.task){
        steps[step]=action
        return proceed(esc(note))
      }
      status.textContent=note
      return
    }
    const notes={ambiguous:'有多个同名结果，已停下，请手动核对。',occupied:'输入已有内容或发生变化，已停下，不覆盖你的输入。',stopped:'已停止，后续操作没有执行。',notFound:'未找到匹配项，后续操作没有执行。'}
    status.textContent=notes[result]||'页面与预期不同，未继续。请到目标应用核对。'
  }
  let requestedCity=''
  function citySetup(name='Tokyo'){
    requestedCity=''
    guidedMinutes=0
    page('查世界时间','<label>城市名<input id="cityInput" maxlength="32" autocomplete="off" value="'+esc(name)+'"></label>'+
      '<small>按系统时钟里的名称填写，例如 Tokyo、London。</small>'+
      '<ol class="steps guideList"><li>进入时钟的城市列表，最多翻一页</li><li>没找到时，在空搜索框填入城市名</li><li>核对城市与同一行的时间，不添加城市</li></ol>'+
      '<div class="guideNotice">「麻瓜 · 操作引导」仅在这次操作中通过无障碍服务读取系统时钟的标签、列表、搜索框和时间。可暂停或停止，切换应用即结束，不截图或上传。</div>'+
      '<p id="guideStatus" role="status"></p>'+
      button('phone:startCity','同意并开始查找','primary')+
      button('phone:citySettings','管理无障碍权限','flat')+
      button('phone:returnTools','返回手机助手','flat'),'tools')
    reportClock()
  }
  async function requestCity(settings){
    const field=$('cityInput'),status=$('guideStatus')
    const city=field.value.trim()
    if(!clockGuide||!status||city.length>32||!/^[A-Za-z\p{Script=Han}]+(?:[ -][A-Za-z\p{Script=Han}]+)*$/u.test(city))throw Error('请只填写城市名，例如 Tokyo')
    await flush()
    if(!status.isConnected||document.hidden||field.value.trim()!==city)return
    requestedCity=settings?'':city
    const result=await call('phoneAction',{task:'cityGuide',city,settings})
    if(!status.isConnected)return
    if(result==='permission'||result==='settings'){
      requestedCity=''
      status.textContent='请在系统中允许「麻瓜 · 操作引导」，返回后再次确认城市。'
    }else if(result==='guiding')status.textContent='正在核对城市。'
    else throw Error('未能打开系统时钟。可在时钟里手动查找。')
  }
  let guidedMinutes=0
  const reportClock=()=>{
    const status=$('guideStatus')
    if(!status)return
    if(status.dataset.task&&inspection)return showInspection(status)
    if(requestedCity&&$('cityInput')){
      const result=window.MaguaNative.clockGuideStatus?.()||''
      const notes={occupied:'搜索框在使用中，未改动原内容。',changed:'页面发生变化，已停下。请在时钟里核对。',stopped:'查找已停止。',ambiguous:'找到同名城市，请到时钟里选择。',notFound:'未核对到同名城市，请检查拼写或手动查看。'}
      if(result.startsWith('city:')){
        const note=requestedCity+' · 查到的当地时间为 '+result.slice(5)+'，未添加城市。'
        if(steps.length>1&&steps[step]?.task==='cityGuide'){
          steps[step]={task:'cityGuide',city:requestedCity}
          requestedCity=''
          return proceed(esc(note))
        }
        status.textContent=note
      }else status.textContent=notes[result]||'正在核对城市。'
      return
    }
    if(!guidedMinutes){
      status.textContent=window.MaguaNative.clockGuideReady?.()?'服务已就绪。请核对本次操作。':'需要先在系统中允许「麻瓜 · 操作引导」。'
      return
    }
    const result=window.MaguaNative.clockGuideStatus?.()
    const messages={
      verified:'在时钟里已核对 '+guidedMinutes+' 分钟。是否开始请在时钟里确认。',
      occupied:'时钟里已经有输入，已停下，原来的数字没有更改。',
      changed:'当前页面或时长与预期不同，已停下。请核对已填的数字。',
      stopped:'引导已停止。已填的数字请在时钟里核对。'
    }
    if(messages[result])status.textContent=messages[result]
  }
  if(!ios)window.addEventListener('maguaForeground',e=>{if(e.detail&&guides.boat!==undefined)reportClock()})
  function clockSetup(minutes=25){
    requestedCity=''
    guidedMinutes=0
    page('时钟引导',duration(minutes).replace('max="180"','max="59"')+
      '<small>1 至 59 分钟 · 可暂停或停止</small>'+
      '<ol class="steps guideList"><li>进入系统时钟的计时器</li><li>仅在时长为空时填数字，逐位核对</li><li>交给你点开始</li></ol>'+
      '<div class="guideNotice">「麻瓜 · 操作引导」使用无障碍服务。仅在你发起引导后读取系统时钟的标签、时长和数字键，点击计时器标签与数字。不会截图、保存或上传页面内容。切换应用就停止，可随时关闭权限。</div>'+
      '<p id="guideStatus" role="status"></p>'+
      button('phone:startClock','同意并开始引导','primary')+
      button('phone:clockSettings','管理无障碍权限','flat')+
      button('phone:returnTools','返回手机助手','flat'),'tools')
    reportClock()
  }
  async function requestClock(settings){
    const minutes=$('minutes')?.valueAsNumber
    if(!clockGuide||!Number.isInteger(minutes)||minutes<1||minutes>59)throw Error('请填写 1 至 59 的整数')
    const status=$('guideStatus')
    await flush()
    if(!status?.isConnected||document.hidden)return
    guidedMinutes=settings?0:minutes
    const result=await call('phoneAction',{task:'clockGuide',minutes,settings})
    if(!status.isConnected)return
    if(result==='permission'||result==='settings'){
      guidedMinutes=0
      status.textContent='请在系统中选择「麻瓜 · 操作引导」。授权后返回这里，确认时间再开始。'
    }else if(result==='guiding'){status.textContent='正在核对时钟。';reportClock()}
    else throw Error('未能打开系统时钟。可以改用普通计时。')
  }
  let steps=[], step=0, tracking=false
  let receipts=[]
  async function checkpoint(phase){
    if(!tracking)return
    const store=journal.current()
    const old=store.state.plan
    store.state.plan=phase?recoveredPlan({steps,step,phase}):null
    try{await store.change()}
    catch(e){store.state.plan=old;throw Error('步骤尚未保存。请检查本机存储和目标应用，再决定是否重试')}
    refreshTasks()
  }
  function resume(){
    const plan=recoveredPlan(journal.current().state.plan)
    steps=plan.steps;step=plan.step;tracking=true;stagedText=''
    if(plan.phase==='review')return advance()
    const skipped=plan.phase==='skipped'
    const note=skipped?'已跳过。':'上次可能已交给目标应用。请先核对，重试可能重复操作。'
    proceed(note,skipped)
  }
  const canTrack=()=>steps.length>1&&!steps.some(item=>item.task==='share'||item.task.endsWith('Guide'))&&window.MaguaNative.phoneJournal?.()===true
  const $ = id => document.getElementById(id)
  const entry = (a, name, detail) => listing('phone:'+a, name, detail, '')
  const page = (title, content, from='') => {
    sheet(title,content)
    parent = from
    $('sheet').classList.add('phonePage')
  }
  function applyStyle(style) {
    const [size, leading] = style.split(':')
    document.documentElement.dataset.font = size
    document.documentElement.dataset.leading = leading
  }
  applyStyle(window.MaguaNative.writingStyle())
  const group = text => '<h3 class="sectionLabel">'+text+'</h3>'
  function settings(inEditor, account) {
    page('设置',
      group('写作')+
      entry('display','正文排版','字号、行距与预览')+
      entry('modelSettings','模型与密钥','DeepSeek · 管理本机密钥和自动接话')+
      group('手机')+
      entry('tools','手机助手','计时、日程、打开应用、分享选段')+
      (!inEditor ? group('个人与资料')+
        entry('profile','我的聊天资料','昵称和头像')+
        entry('replies','角色接话设置','管理接话方式与主动来信')+
        listing('cloud:devices',account,'','') : '')+
      entry('storage','存储与备份','本机资料、导出和恢复'))
  }
  function display() {
    const radio = (key,items) => '<div class="choices">'+Object.entries(items).map(([id,text])=>
      '<label><input type="radio" name="'+key+'" value="'+id+'" '+(document.documentElement.dataset[key]===id?'checked':'')+'><span>'+text+'</span></label>').join('')+'</div>'
    page('正文排版','<div class="sample" id="sample">灯火沿着河岸亮起来。<br>她收好纸笔，沿石阶慢慢走向渡口。</div>'+
      group('字号')+radio('font',{small:'小',medium:'标准',large:'大'})+
      group('行距')+radio('leading',{compact:'紧凑',normal:'标准',loose:'宽松'})+
      button('phone:saveStyle','保存排版','primary')+'<small>仅调整这台手机的编辑器，不修改书稿。</small>','settings')
    const preview = () => {
      for (const key of ['font','leading']) $('sample').dataset[key] = document.querySelector('input[name="'+key+'"]:checked').value
    }
    for (const input of $('sheet').querySelectorAll('input')) input.onchange = preview
    preview()
  }
  let sharedInput=false
  function tools(command='', from='',shared=false) {
    detectGuides()
    sharedInput=shared
    previous=command;fromTools=from
    steps=[]; step=0; tracking=false
    stagedText = shared?'':selection()
    page('手机助手',
      (journal.current().state.plan?entry('resume','继续上次操作','先检查上次结果，不会自动重发')+button('phone:drop','结束上次任务','flat'):'')+
      (shared?'<small class="sourceHint">来自其他应用 · 请核对文字。只在本机识别，查看后再决定是否执行。</small>':'')+
      '<label>想让手机做什么？<textarea id="instruction" maxlength="240" rows="2" enterkeyhint="go" autocomplete="off" placeholder="先计时 25 分钟，再明天 8 点提醒我改稿">'+esc(command)+'</textarea></label>'+
      button('phone:parse','查看操作','primary')+
      '<div class="phoneExamples">'+example(daily,'dailyRoutine')+example(legacy,'localRoutine')+
      button('phone:routine','写作计时 · 约改稿','flat')+
      (guides.math&&guides.units?button('phone:mathRoutine','算式 · 时间换算','flat'):'')+'</div>'+
      group('常用操作')+entry('timer','专注写作',ios?'25 分钟后收到本机通知':'用时钟计时 25 分钟')+entry('calendar','安排写作时间','在日历里准备一条日程')+
      (iphone?entry('reminders','管理专注提醒','查看、取消或检查通知权限')+entry('shortcuts','快捷指令','从系统打开写作、聊天或计时'):'')+
      (guides.display?entry('displayGuide','查自动息屏时间','读取系统显示设置中的超时时间')+
        entry('brightnessGuide','查屏幕亮度','查看当前百分比，不调节亮度'):'')+
      (guides.boat?entry('boatGuide','查渡口班次','BoatLab · 跨应用翻页和查找演示'):'')+
      (clockGuide?entry('cityGuide','查世界时间','在时钟里翻页、搜索并核对城市时间'):'')+
      (clockGuide?entry('clockGuide','带我填计时器','跟随时钟页面操作，停在开始前'):'')+
      (ios?'':entry('open','打开应用或搜索','仅支持允许外部搜索的应用'))+
      entry('map','地图找地点','查找地点或预览路线')+(ios?'':entry('web','网页搜索','将关键词交给系统搜索应用'))+
      (stagedText ? entry('share','分享选段','只带上选中的 '+stagedText.length+' 个字符') : '<small>分享时，先在编辑器里选中文字，再点「手机助手」。</small>')+
      '<small>本机识别，无需电脑或安装 Node。每次先让你核对，再交给系统应用。</small>', from)
    $('instruction').onkeydown = e => {
      if (e.key === 'Enter' && !e.isComposing) {e.preventDefault(); $('sheet').querySelector('[data-do="phone:parse"]').click()}
    }
  }
  const duration = value => '<label>时长（分钟）<input type="number" id="minutes" min="1" max="180" inputmode="numeric" value="'+value+'"></label>'
  function begin(actions){
    if(!actions&&localLookupIntent($('instruction').value))throw Error('无法在本机查找。请检查应用支持情况，使用简短且不含敏感信息的关键词。')
    if(!actions)throw Error('一次可以安排 1 到 4 步。试试「先计时 25 分钟，再明天 8 点提醒我改稿」')
    if(actions.some(a=>a.task==='share')&&(!stagedText||stagedText.length>2000))throw Error('请先在正文里选择 1 到 2000 个字符')
    if(ios&&actions.some(a=>a.task==='web'))throw Error('暂不支持 iPhone 网页搜索，请在浏览器中搜索')
    if(ios&&actions.some(a=>['open','search'].includes(a.task)&&a.app&&!['地图','苹果地图','Maps'].includes(a.app)))throw Error('iPhone 目前支持打开苹果地图或搜索地点，请检查应用名称')
    fromTools=parent
    previous=$('instruction').value
    steps=actions; step=0; receipts=[]
    if(steps.length===1)return plan(steps[0])
    page('核对操作顺序','<ol class="steps">'+steps.map(item=>'<li>'+esc(summary(item))+'</li>').join('')+'</ol>'+
      '<small>按顺序逐步确认。切到其他应用后，返回麻瓜再继续，不会在后台自动执行。</small>'+
      (canTrack()?'<label class="vaultToggle"><input type="checkbox" id="keepPlan" '+(sharedInput||journal.current().state.plan?'':'checked')+'>在本机保留步骤和确认过的内容，退出后可继续</label>':'')+
      button('phone:advance','查看第一步','primary')+button('phone:cancel','取消全部','flat'),'tools')
  }
  function advance(){
    if(!steps[step])return
    plan(steps[step])
    const hint=document.createElement('small')
    hint.textContent='第 '+(step+1)+' 步，共 '+steps.length+' 步 · 核对下方内容'
    $('sheet').querySelector('.stack').prepend(hint)
    const cancel=$('sheet').querySelector('[data-do="phone:cancel"]')
    if(cancel)cancel.textContent='停止后续操作'
    else $('sheet').querySelector('.stack').insertAdjacentHTML('beforeend',button('phone:cancel','停止后续操作','flat'))
    if(tracking)$('sheet').querySelector('.stack').insertAdjacentHTML('beforeend',button('phone:pause','暂停并返回','flat'))
    if(steps.length>1)$('sheet').querySelector('.stack').insertAdjacentHTML('beforeend',
      '<div class="stepTools">'+(step>0?button('phone:previous','复查上一步','flat'):'')+
      button('phone:skip','跳过这一步','flat')+'</div>')
  }
  function proceed(note,skipped=false){
    if(steps.length===1)return false
    receipts.length=step
    if(!skipped&&[...localTasks,'mathGuide','unitGuide','displayGuide','brightnessGuide','boatGuide'].includes(steps[step].task))receipts[step]=note
    step++
    let remaining=button('phone:cancel','完成','primary')
    const earlier=receipts.slice(0,step-1).filter(Boolean)
    if(step===steps.length&&earlier.length)remaining='<section class="guideReceipts"><h3>之前核对的结果</h3>'+
      earlier.map(value=>'<p>'+value+'</p>').join('')+'</section>'+remaining
    if(step<steps.length)remaining='<p>下一步 · '+esc(summary(steps[step]))+'</p>'+
      button('phone:advance','核对下一步','primary')+button('phone:cancel','停止后续操作','flat')
    page(skipped?'已跳过这一步':'核对操作结果',
      '<small>第 '+step+' 步，共 '+steps.length+' 步</small><b>'+esc(summary(steps[step-1]))+'</b><p>'+note+'</p>'+remaining+
      (tracking?button('phone:pause','稍后核对','flat'):'')+button('phone:previous',skipped?'返回这一步':'修改或重试这一步','flat'),'tools')
    return true
  }
  function plan(action) {
    const {task} = action
    if(localTasks.includes(task))return lookupSetup(action)
    if(task==='mathGuide'||task==='unitGuide')return calculatorSetup(action)
    const confirm = label => button('phone:run-'+task,label,'primary')+button('phone:cancel','取消','flat')
    if(['boatGuide','displayGuide','brightnessGuide'].includes(task))return inspectSetup(action)
    if (task === 'cityGuide')return citySetup(action.city)
    if (task === 'timer') return page('专注写作', duration(action.minutes ?? 25)+
      (ios?'<p>首次使用需允许通知。到时由麻瓜发送一条本机提醒，静音与专注模式可能影响提示。</p>'+(iphone?'<small>这台 iPhone 一次保留一个专注提醒。重新安排会替换上一次的提醒。</small>':'')+confirm('安排本机提醒'):
        '<p>用系统时钟设置倒计时。计时开始后，可在时钟里暂停或结束。</p>'+confirm('交给时钟')+(clockGuide&&steps.length===1?button('phone:clockGuide','带我填好，手动开始','flat'):'')),'tools')
    if(task==='map'||task==='web'){
      const maps=task==='map'
      return page(maps?'地图和路线':'网页搜索','<label>'+(maps?'地点':'搜索词')+'<input id="query" maxlength="80" value="'+esc(action.query||'')+'" autocomplete="off"></label>'+
        (maps?'<label class="vaultToggle"><input type="checkbox" id="route" '+(action.route?'checked':'')+'>预览前往这里的路线</label>':'')+
        '<p>'+(maps?(ios?'地点交给苹果地图。':'查找交给地图应用，预览路线会打开 Google 地图链接。'):'将关键词交给系统搜索应用。')+'目标应用可能联网，不附带正文或聊天。</p>'+confirm(maps?'交给地图':'交给系统搜索'),'tools')
    }
    if (task === 'open' || task === 'search') {
      page(ios?'苹果地图':'打开应用或搜索',
        '<label>应用名称<input id="appName" maxlength="40" placeholder="输入桌面上显示的完整名称" value="'+esc(ios?'地图':action.app)+'" '+(ios?'readonly':'')+'></label>'+
        '<label>搜索词（选填）<input id="query" maxlength="80" autocomplete="off" placeholder="留空则只打开应用" value="'+esc(action.query)+'"></label>'+
        '<p>搜索词会交给这一个应用，它可能会联网。麻瓜不会读取对方的屏幕或搜索结果。</p>'+confirm('确认打开'),'tools')
      const update = () => $('sheet').querySelector('[data-do^="phone:run-"]').textContent =
        $('query').value.trim()?'交给应用搜索':'确认打开'
      $('appName').oninput=$('query').oninput=()=>{
        update()
        $('sheetError').textContent=''
        $('sheetError').hidden=true
        $('searchFallback')?.remove()
      }
      update()
      return
    }
    if (task === 'share') {
      if (!stagedText || stagedText.length>2000) throw Error('请在正文里选择 1 至 2000 个字符，再打开手机助手')
      return page('分享选段','<small>只分享以下选中的文字。</small><div class="block excerpt">'+esc(stagedText)+'</div>'+
        (ios?'<small>请在系统分享面板手动选择'+(action.app?esc(action.app):'接收应用')+'，取消后可返回修改。</small>':'<label>接收应用（选填）<input id="shareTo" maxlength="40" placeholder="留空打开系统分享面板" value="'+esc(action.app||'')+'"></label>')+
        '<small>确认后应用会收到这段文字，请自行选择收件人并发送。</small>'+confirm('交给接收应用'),'tools')
    }
    if (task !== 'calendar') throw Error('暂时只支持下方列出的操作')
    const date = action.date || new Date(Date.now()+3600000)
    page('安排写作时间','<label>日程标题<input id="eventTitle" maxlength="80" value="'+esc(action.title||'写作时间')+'"></label>'+
      '<label>日期<input type="date" id="day" value="'+dateValue(date)+'"></label>'+
      '<label>开始时间<input type="time" id="clock" value="'+clockValue(date)+'"></label>'+duration(action.minutes??30)+
      '<small>使用手机本地时间。请在日历中确认保存，提醒方式由日历决定。</small>'+
      (iphone&&window.maguaCalendarEditor===false?'<p>请在 iOS 16 上保存日历文件，再手动导入。</p>':button('phone:run-calendar','打开日历草稿','primary'))+
      button('phone:run-file','改存为日历文件')+
      '<small>日历打不开时，可先保存 .ics 文件，再用支持导入的日历打开。仅保存文件不会触发提醒。</small>','tools')
  }
  async function execute(task) {
    const data = {task:task==='file'?'calendar':task}
    if (task === 'timer' || data.task === 'calendar') {
      const minutes = $('minutes').valueAsNumber
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 180) throw Error('时长请填写 1 至 180 的整数')
      data.minutes = minutes
    }
    if (data.task === 'calendar') {
      const raw = $('day').value+'T'+$('clock').value
      const date = new Date(raw)
      if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now() || dateValue(date)+'T'+clockValue(date)!==raw) throw Error('请选择还没到的有效时间')
      data.start = date.getTime()
      if (data.start>Date.now()+366*86400000) throw Error('请安排在未来一年内')
      data.title = $('eventTitle').value.trim()
      if (!data.title) throw Error('请填写日程标题')
    } else if (task === 'open' || task === 'search') {
      const query=$('query').value.trim()
      data.task=query?'search':'open'
      if(query)data.query=query
      data.app = $('appName').value.trim()
      if (!data.app) throw Error('请填写应用名称')
    } else if (task === 'share') {
      if (!stagedText || stagedText!==selection()) throw Error('选段已变化，请返回重新选择')
      data.excerpt = stagedText
      const destination=$('shareTo')?.value.trim()
      if(destination)data.app=destination
    } else if(task==='map'||task==='web'){
      data.query=$('query').value.trim()
      if(!data.query)throw Error('请填写关键词或地点')
      if(task==='map')data.route=$('route').checked
    } else if (task !== 'timer') throw Error('不支持此操作')
    const confirmButton = $('sheet').querySelector('[data-do="phone:run-'+task+'"]')
    if (!confirmButton) return
    await flush()
    if (!confirmButton.isConnected || document.hidden) return
    // Keep any edits for a retry, without retaining a copy of selected prose.
    if(steps.length>1){
      const {excerpt,...action}=data
      steps[step]={...action,...(action.task==='calendar'?{date:new Date(action.start)}:{})}
    }
    await checkpoint('uncertain')
    if(!confirmButton.isConnected||document.hidden)return
    if (task==='file') {
      const result=await call('export',{name:'Magua-'+dateValue(new Date(data.start))+'.ics',text:calendarFile(data)})
      if (result==='ok' && confirmButton.isConnected && !proceed('日历文件已保存。请导入日历后再核对提醒时间。')) page('已保存日历文件','<p>请在文件管理器中打开刚才的 .ics 文件，导入日历后再核对提醒时间。</p>'+button('phone:cancel','完成','primary'),'tools')
      return
    }
    let result
    try{result=await call('phoneAction',data)}
    catch(e){
      if(!confirmButton.isConnected)return
      if(data.task==='search'&&!$('searchFallback')){
        confirmButton.insertAdjacentHTML('afterend','<div id="searchFallback" class="stepTools">'+
          button('phone:selectQuery','选中关键词','flat')+button('phone:openInstead','改为只打开','flat')+'</div>')
      }
      throw e
    }
    if(!confirmButton.isConnected)return
    if(iphone&&result==='cancelled'){
      await checkpoint('review')
      if(confirmButton.isConnected){
        const note=$('sheetError')
        note.hidden=false
        note.textContent=task==='share'?'已取消分享，选段没有发送。':'已取消日程，仍可修改或返回。'
      }
      return
    }
    if(!['opened','scheduled','saved','shared'].includes(result))throw Error('未收到确认，请先在目标应用检查结果')
    await checkpoint('returned')
    if(!confirmButton.isConnected)return
    const status={scheduled:'已安排本机计时提醒。',saved:'已在日历保存日程。',shared:'已完成系统分享操作。',opened:'已交给系统。请先在目标应用中核对结果。'}
    if(proceed(status[result]))return
    if(result==='scheduled')return page('已安排提醒','<p>'+data.minutes+' 分钟后由本机通知你。</p>'+button('phone:cancel','完成','primary'),'tools')
    if(task!=='calendar'||result==='saved')close()
  }
  async function handle(action) {
    if(action==='parse'||action==='resume')detectGuides()
    if (action.startsWith('run-')) return execute(action.slice(4))
    if(iphone&&['reminders','cancelReminder','notificationSettings','shortcuts'].includes(action)){
      return window.maguaIPhone.tools(action,{call,page,button,flush})
    }
    switch (action) {
      case 'boatGuide':return inspectSetup({task:'boatGuide',shore:'北岸'})
      case 'displayGuide':
      case 'brightnessGuide':return inspectSetup({task:action})
      case 'startLookup':return requestInspection(false)
      case 'inspectSettings':return requestInspection(true)
      case 'cityGuide':return citySetup()
      case 'startCity':return requestCity(false)
      case 'citySettings':return requestCity(true)
      case 'clockGuide':return clockSetup($('minutes')?.valueAsNumber||25)
      case 'startClock':return requestClock(false)
      case 'clockSettings':return requestClock(true)
      case 'returnTools':return tools(previous,fromTools,sharedInput)
      case 'display':return display()
      case 'saveStyle':{
        const {font,leading} = $('sample').dataset
        const style = await call('writingStyle',{style:font+':'+leading})
        applyStyle(style)
        return
      }
      case 'model':return page('模型与费用','<p>写作时，在作品内打开「设置」配置 DeepSeek。进入角色对话后，可在「设置」中配置聊天密钥。</p><p>密钥仅在当前创作空间本次停留期间有效。退出空间后清除。向模型发送内容会使用你的额度。</p>','settings')
      case 'storage':return page('存储与备份','<p>长篇、同人和创造各自保存。进入对应书架，点「导入和备份」即可导出或恢复。</p><p>角色对话可在「备份」中导出。备份文件为明文，请妥善保管。卸载前请先完成备份。</p>','settings')
      case 'dailyRoutine':
      case 'localRoutine':{
        const examples={noteGuide:'在便签里找 Travel',agendaGuide:'在日历里查 Travel',folderGuide:'在文件管理器里找图片文件夹',
          contactGuide:'在通讯录里找 Reading',habitGuide:'在习惯里找 Reading',albumGuide:'在相册里找 Reading'}
        $('instruction').value=(action==='dailyRoutine'?daily:legacy).map(task=>examples[task]).join('，再')
        $('instruction').focus()
        return
      }
      case 'mathRoutine':
        $('instruction').value='先用 OpenCalc 算 24×5，再用 Fossify 把 2 小时换成秒'+(guides.display?'，再查屏幕亮度':'')
        return
      case 'parse':return begin(planSteps($('instruction').value,new Date(),asCity,guides))
      case 'routine':
        $('instruction').value='先专注 25 分钟，再明天晚上 8 点提醒我改稿'
        return begin(planSteps($('instruction').value))
      case 'resume':return resume()
      case 'selectQuery':$('query').focus();$('query').select();return
      case 'openInstead':$('query').value='';$('query').oninput();$('sheetError').hidden=true;return
      case 'pause':return close()
      case 'drop':tracking=true;await checkpoint(null);return close()
      case 'advance':
        if($('keepPlan')){
          tracking=$('keepPlan').checked
          if(tracking&&journal.current().state.plan){
            tracking=false
            throw Error('还有一件待核对的事，请先结束上次任务，或取消勾选')
          }
        }
        await checkpoint('review')
        return advance()
      case 'previous':
        if(step>0){step--;await checkpoint('review');return advance()}
        return
      case 'skip':
        if(steps.length>1&&steps[step]){
          await checkpoint('skipped')
          return proceed('本次未调用应用。此前交出的操作仍需自己核对。',true)
        }
        return
      case 'map':case 'web':case 'timer':case 'calendar':case 'open':case 'share':return begin([{task:action}])
      case 'cancel':await checkpoint(null);return close()
      default:throw Error('不支持此操作')
    }
  }
  function clear() {
    parent=''
    $('sheet').classList.remove('phonePage')
  }
  function offline(fromSettings) {
    page('账号与同步','<p>当前使用本机存储。作品、角色聊天和资料不会自动发送到其他设备。</p><p>这个体验包暂未开放账号登录。换机或卸载前，请先导出备份。</p>'+
      button('phone:storage','查看备份方法'),fromSettings?'settings':'')
  }
  function recognizes(text){
    detectGuides()
    return localLookupIntent(text)||!!planSteps(text,new Date(),asCity,guides)
  }
  return {settings, tools, handle, clear, offline, backToSettings:()=>{parent='settings'}, recognizes, parent:()=>parent, returnToTools:()=>tools(previous,fromTools,sharedInput),
    reset(){clear(); inspection=null; calculation=null; receipts=[]; requestedCity='';guidedMinutes=0;tracking=false; sharedInput=false; steps=[]; step=0; stagedText=''; previous=''; fromTools=''}}
}
