/** Local book, real Host read methods, scripted external model. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { MaguaRuntime, developScene, repetitiveTakes, type AgentModel, type SceneRequest } from '@magua/novel-core'
import { NovelService } from '../src/service.ts'
import { SceneService } from '../src/scene-service.ts'
import { WritingBudgetStore } from '../src/writing-budget.ts'
import { WritingTaskStore } from '../src/writing-tasks.ts'

const route = { provider: 'offline', model: 'fixture' }

it('reopens book memory, restricts evidence, rejects stale consent and accounts for independent calls', async () => {
  const root = await mkdtemp(join(tmpdir(), 'magua-scene-'))
  try {
    const library = new NovelService()
    await library.open(root)
    const { id: bookId } = await library.createBook({ title: '渡' })
    const other = await library.createBook({ title: '渡' })
    const chapter = async (content: string) => {
      const c = await library.createChapter(bookId, { title: content })
      return library.writeChapter(bookId, c.id, { content, baseRevision: c.revision, source: 'import' })
    }
    const before = await chapter('船票只有两个孔')
    const c = await chapter('船票呢？')
    await chapter('船票和未来结局')
    await library.recordDecision(bookId, before.id, { decision: 'approved', note: '别叫名字' })
    await library.recordDecision(bookId, before.id, { decision: 'rework', note: '拒绝内容' })
    const memory = await library.createMaterial({ title: '票', kind: 'memory', bookId, body: '船票折两次' })
    await library.createMaterial({ title: '票', kind: 'memory', bookId: other.id, body: '船票串书' })
    await library.createMaterial({ title: '票', kind: 'memory', bookId: null, body: '未授权的全库船票' })
    const reader = new NovelService()
    await reader.open(root)
    const tasks = new WritingTaskStore(join(root, 'trace.json'))
    const service = new SceneService(reader, tasks, new WritingBudgetStore(join(root, 'budget.json')))
    const anchor = { bookId, chapterId: c.id, created: c.createdAt, revision: c.revision,
      quote: '船票', question: '船票', start: 0, end: 2 }
    const { sources, snapshot, preceding } = await service.preview(anchor)
    expect(preceding).toBe(1)
    expect(sources.map(s => s.excerpt)).toEqual(['船票折两次', '别叫名字'])
    const request: SceneRequest = { anchor, runId: '1234567890123456', snapshot, approved: [sources[0]!.id],
      kind: 'pair', insert: true, allowSearch: true, preferences: [], candidate: '' }
    const trace: string[] = []
    const model: AgentModel = {
      open({ role, input }) {
        trace.push(role)
        expect(input).not.toMatch(/未来结局|别叫名字|全库|串书|拒绝内容/)
        if (role !== 'editor') {
          expect(input).toContain('核对完毕')
          expect(input).toContain('船票只有两个孔')
          expect(input).not.toContain('第一个作者的输出')
          expect(input).toContain(role === 'action' ? '折纸' : '改口')
          expect(input).not.toContain(role === 'action' ? '改口' : '折纸')
        }
        return { async next(tools, results) {
          if (role !== 'editor') {
            expect(tools).toHaveLength(0)
            return { text: role === 'action' ? '第一个作者的输出' : '另一稿', calls: [] }
          }
          if (!results.length) return { text: '', calls: [{ name: 'find_passages', id: 'read', arguments: '{"query":"船票"}' }] }
          expect(results[0]?.result).toContain('船票只有两个孔')
          return { text: '【共同依据】\n核对完毕\n【动作稿】\n折纸\n【对白稿】\n改口', calls: [] }
        } }
      },
    }
    const report = await service.run(request, model, route)
    expect([trace, report.requests, report.lookups.length]).toMatchInlineSnapshot(`
      [
        [
          "editor",
          "action",
          "dialogue",
        ],
        4,
        1,
      ]
    `)
    expect((await tasks.list())[0]).toMatchObject({ status: 'ok', contextCitations: 1 })
    expect(await reader.readChapter(bookId, c.id)).toEqual(c)
    await reader.updateMaterial(memory.id, { archived: true })
    await expect(service.run(request, model, route)).rejects.toThrow('可用记忆')
    expect(trace).toHaveLength(3)
    await reader.writeChapter(bookId, c.id, { content: '变了', baseRevision: c.revision, source: 'import' })
    await expect(service.preview(anchor)).rejects.toThrow('正文已变化')
    await service.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it.each([
  ['find_passages', '[]'], ['find_passages', '{"query":"票","bookId":"other"}'],
  ['write_chapter', '{"query":"票"}'], ['find_passages', '{'],
])('denies the whole tool batch before dispatching %s %s', async (name, args) => {
  let searches = 0
  const model: AgentModel = { open: () => ({
    async next() { return { text: '', calls: [
      { name: 'find_passages', arguments: '{"query":"name"}', id: '1' }, { name, arguments: args, id: '2' },
    ] } },
  }) }
  const runtime = new MaguaRuntime(model, new AbortController().signal, 3, 500)
  await expect(runtime.delegate({ role: 'editor', system: '', input: '', maxTokens: 20 },
    [{ name: 'find_passages', description: '', async search() { ++searches; return '' } }]))
    .rejects.toMatchObject({ code: 'INVALID_INPUT' })
  expect(searches).toBe(0)
  expect(runtime.requests).toBe(1)
})

it('answers every tool id but only executes four approved lookups before completing', async () => {
  const searches: string[] = []
  const model: AgentModel = { open: () => ({
    async next(tools, results) {
      if (!results.length) return { text: '', calls: Array.from({length:6}, (_,i) => ({
        name:'find_passages', id:String(i), arguments:JSON.stringify({query:'词'+i}),
      })) }
      expect(tools).toEqual([])
      expect(results.map(r => r.id)).toEqual(['0','1','2','3','4','5'])
      expect(JSON.parse(results[4]!.result).skipped).toContain('未执行')
      return { text:'已核查前四项', calls:[] }
    },
  }) }
  const runtime = new MaguaRuntime(model, new AbortController().signal, 3, 500)
  expect(await runtime.delegate({ role:'editor',system:'',input:'',maxTokens:20 },
    [{ name:'find_passages', description:'', async search(q) { searches.push(q); return 'ok' } }])).toBe('已核查前四项')
  expect(searches).toEqual(['词0','词1','词2','词3'])
  expect(runtime.requests).toBe(2)
})

// This is the synthetic ferry scene. A longer take used to pass by inserting one spoken line.
it('revises a padded copy once without sending either draft to the other writer', async () => {
  const original = '他把身子往旁边让了让，露出背后的票价表。手伸到票夹里，抽出一张，对折，剪口朝着自己，递过来。手指没碰到她。她翻开，两个眼，挨得很近。'
  const padded = '他把身子往旁边让了让，露出背后的票价表，最底下那行被袖口磨得发白。他伸手从票夹里抽出一沓，撕下一张，对折了剪，剪口朝着自己，递过来，手指没碰到她。她翻开看，两个眼，挨得很近。“就一趟。”他眼睛还望着票价表，像在说上面写着呢，说完就把手收回去了。'
  const other = '“今天谁值班？”她没往窗口走，隔着三个人问。父亲从队尾挪到她身后。'
  expect(repetitiveTakes(original, padded)).toBe(true)
  expect(repetitiveTakes('“我没有。”', '我，没有！')).toBe(true)
  const replies = ['**【共同依据】** 渡船\n**【动作稿】** 折纸\n**【对白稿】** 改口',original,padded,other]
  const seen: string[] = []
  const model: AgentModel = { open: spec => {
    if (spec.role !== 'editor') expect(spec.system).toContain('叙述者始终自称')
    seen.push(spec.input)
    return {async next(){ return {text: replies.shift()!,calls:[]} }}
  }}
  const request: SceneRequest = { anchor:{bookId:'book',chapterId:'chapter',created:'now',revision:1,quote:'“爸。”我望着他。',question:'道歉',start:0,end:9},
    runId:'1234567890123456',snapshot:'local',approved:[],kind:'pair',insert:false,allowSearch:false,preferences:[],candidate:'' }
  const report = await developScene(new MaguaRuntime(model,new AbortController().signal,5,5000),request,{sources:[]},'offline')
  expect(report.requests).toBe(4)
  expect(report.turns.map(t=>t.text).slice(1)).toEqual([original,other])
  expect(seen[1]).not.toContain('改口')
  expect(seen[2]).not.toContain('折纸')
  expect(seen.join('')).not.toContain('票价表')
  replies.push('未分栏',original,padded)
  await expect(developScene(new MaguaRuntime(model,new AbortController().signal,3,5000),request,{sources:[]},'offline')).rejects.toThrow('两稿重复')
  expect(seen).toHaveLength(7)
})
