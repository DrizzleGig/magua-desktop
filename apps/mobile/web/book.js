// A mode owns one revisioned file. Only native storage can acknowledge a commit.
'use strict'
const Book = (() => {
  const modes = ['novel', 'fanfic', 'roleplay', 'creative']
  const id = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), x => x.toString(16).padStart(8, '0')).join('')
  const unit = (name, text = '') => ({id:id(), name, text, revision:1, history:[], proposal:null, messages:[], input:'', notes:''})
  const record = (mode, title, source = '') => {
    const first = unit(({novel:'第一章', fanfic:'分支 1', roleplay:'初遇', creative:'SKILL.md'})[mode],
      mode === 'creative' ? '# '+title+'\n\n## 使用场景\n\n## 步骤\n\n## 输出格式\n' : '')
    return {id:id(), title, source, units:[first], current:first.id}
  }
  function open(mode, raw) {
    if (!modes.includes(mode)) throw Error('无法识别工作区')
    if (raw === null) return {format:1, mode, generation:0, records:[]}
    const data = JSON.parse(raw)
    if (data.format !== 1 || data.mode !== mode || !Number.isSafeInteger(data.generation) || data.generation < 1 ||
        !Array.isArray(data.records)) throw Error('资料版本或工作区不符，原文件已保留')
    const ids = new Set()
    for (const project of data.records) {
      if (!Array.isArray(project.units) || !project.units.some(u => u.id === project.current) ||
          typeof project.title !== 'string' || typeof project.source !== 'string') throw Error('资料不完整')
      for (const item of [project, ...project.units]) {
        if (ids.has(item.id) || !/^[a-f0-9]{32}$/.test(item.id)) throw Error('资料标识冲突')
        ids.add(item.id)
      }
      for (const u of project.units) {
        if (typeof u.text !== 'string' || typeof u.name !== 'string' || typeof u.input !== 'string' || typeof u.notes !== 'string' ||
            !Number.isSafeInteger(u.revision) || u.revision < 1 || !Array.isArray(u.history) || !Array.isArray(u.messages)) throw Error('内容不完整')
      }
    }
    return data
  }
  const baseline = (mode, project, u) => ({mode, project:project.id, unit:u.id, revision:u.revision, before:u.text})
  function eligible(mode, project, u) {
    const p = u.proposal
    return !!p && typeof p.text === 'string' && !!p.text.trim() &&
      Object.entries(baseline(mode,project,u)).every(([key,value]) => p[key] === value)
  }
  function change(u, text, checkpoint = false) {
    if (u.text === text) return
    if (checkpoint) u.history = [u.text,...u.history].slice(0,10)
    u.text = text
    u.revision++
  }
  function accept(mode, project, u, append) {
    if (!eligible(mode,project,u)) throw Error('原稿已经改变，候选只供对照')
    change(u, append && u.text ? u.text+'\n'+u.proposal.text : u.proposal.text, true)
    u.proposal = null
  }
  return {modes, unit, record, open, baseline, eligible, change, accept}
})()
if (typeof module !== 'undefined') module.exports = Book
