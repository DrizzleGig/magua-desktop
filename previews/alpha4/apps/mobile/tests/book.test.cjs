const assert = require('node:assert/strict')
const {test} = require('node:test')
const Book = require('../web/book.js')
test('literal name checker counts overlapping names once and keeps line numbers',()=>{
  const report=Book.aliasReport('林、林老师、.*','林老师到了。\n林在等。.*')
  assert.match(report,/林老师 · 1 次（第 1 行）/)
  assert.match(report,/林 · 1 次（第 2 行）/)
  assert.match(report,/\.\* · 1 次/)
  assert.throws(()=>Book.aliasReport('小林、小林','测试'))
})
test('Files round-trip only in the workspace that owns them',()=>{
  for(const mode of Book.modes){
    const shelf=Book.open(mode,null)
    shelf.records.push(Book.record(mode,'测试项目','原作第一段'))
    shelf.generation++
    const raw=JSON.stringify(shelf)
    assert.deepEqual(Book.open(mode,raw),shelf)
    for(const other of Book.modes.filter(k=>k!==mode))assert.throws(()=>Book.open(other,raw))
    assert.throws(()=>Book.open(mode,raw.slice(0,-3)))
  }
})
test('A candidate cannot cross chapters, workspaces, revisions or edited text',()=>{
  const r=Book.record('novel','船')
  const u=r.units[0]
  u.text='原稿'
  const p={...Book.baseline('novel',r,u),text:'候选'}
  for(const key of ['mode','project','unit','revision','before']){
    u.proposal={...p,[key]:undefined}
    assert.throws(()=>Book.accept('novel',r,u,false))
    assert.equal(u.text,'原稿')
  }
  u.proposal=p
  Book.change(u,'新稿')
  Book.change(u,'原稿')
  assert.throws(()=>Book.accept('novel',r,u,false))
})
test('Only explicit adoption can replace a branch and its original is retained',()=>{
  const r=Book.record('fanfic','分岔','原作')
  const u=r.units[0]
  u.text='开头'
  u.proposal={...Book.baseline('fanfic',r,u),text:'后文'}
  assert.throws(()=>Book.accept('fanfic',r,{...u,id:Book.unit('旁支').id},true))
  Book.accept('fanfic',r,u,true)
  assert.equal(u.text,'开头\n后文')
  assert.equal(u.history[0],'开头')
  assert.equal(r.source,'原作')
  assert.equal(u.proposal,null)
})

test('Import copies never acquire editorial authority or cross spaces',()=>{
  const shelf=Book.open('novel',null)
  const r=Book.record('novel','作品')
  const u=r.units[0]
  u.text='原文'
  u.proposal={...Book.baseline('novel',r,u),text:'旧候选'}
  const file={name:'a.json',text:JSON.stringify({...shelf,generation:4,records:[r]})}
  const [copy]=Book.previewImport('novel',file,shelf)
  assert.notEqual(copy.id,r.id)
  assert.equal(copy.current,copy.units[0].id)
  assert.equal(copy.units[0].proposal.text,'旧候选')
  assert.equal(Book.eligible('novel',copy,copy.units[0]),false)
  assert.throws(()=>Book.previewImport('fanfic',file,Book.open('fanfic',null)))
  const [fanfic]=Book.previewImport('fanfic',{name:'书稿.md',text:'原作'},Book.open('fanfic',null))
  assert.equal(fanfic.source,'原作')
  assert.equal(fanfic.units[0].text,'')
  assert.equal(shelf.records.length,0)
})
