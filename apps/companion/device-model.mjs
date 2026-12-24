// Only metadata comes back from the platform. Secrets stay in its credential store.
export const storedModel='@magua:on-device'
export function deviceModel(call){
 const supported=window.MaguaNative?.deviceCredentials?.()===true
 let settings
 function parse(raw){
  if(!raw)return undefined
  const p=JSON.parse(raw)
  if(![0,5,20,50].includes(p.limit)||!Array.isArray(p.paused)||p.paused.some(id=>typeof id!=='string'))throw Error('请重新设置自动接话')
  return p
 }
 return {
  supported,
  get saved(){return !!settings},
  get key(){return settings?storedModel:''},
  get limit(){return settings?.limit||0},
  automatic(id){return settings&&!settings.paused.includes(id)?settings.limit:0},
  async load(){settings=undefined;if(supported)settings=parse(await call('modelStatus'))},
  reset(){settings=undefined},
  async remember(key,limit=settings?.limit||0,room,disabled=false){
   if(!supported||!key||![0,5,20,50].includes(limit))throw Error('无法保存到本机')
   const paused=new Set(settings?.paused||[])
   if(room){if(disabled)paused.add(room);else paused.delete(room)}
   const prefs=JSON.stringify({limit,paused:[...paused]})
   const response=await call('rememberModel',{key,prefs})
   if(response!==prefs)throw Error('保存未完成，请检查系统安全存储')
   settings=parse(response)
   return storedModel
  },
  async forget(){if(supported)await call('forgetModel');settings=undefined}
 }
}
