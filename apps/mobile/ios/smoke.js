// Only used in the separate simulator test build.
const text = '合成手稿在冷启动后仍可读取'
const click = name => document.querySelector('[data-do="'+name+'"]').click()
const wait = async selector => {
  for(let n=0;n<160;n++){
    const el=document.querySelector(selector)
    if(el)return el
    await new Promise(resolve=>setTimeout(resolve,50))
  }
  throw Error(selector)
}
await wait('.tile')
click('enter')
await wait('[data-do="new"]')
if(document.querySelector('[data-do="open"]')){
  click('open')
  const page=await wait('#page')
  return page.value===text ? 'reopened':'mismatch'
}
click('new')
;(await wait('#title')).value='渡口'
click('create')
const page=await wait('#page')
page.value=text
page.dispatchEvent(new Event('input',{bubbles:true}))
for(let n=0;n<120;n++){
  if(document.querySelector('#status').textContent==='已存本机')return 'saved'
  await new Promise(resolve=>setTimeout(resolve,50))
}
return 'save-failed'
