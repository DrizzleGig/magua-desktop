import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DemandBoardStore } from '../src/demand-board.ts'

let dir: string
let file: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'magua-demand-'))
  file = join(dir, 'board.json')
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('DemandBoardStore', () => {
  it('seeds three local posts and sorts by local votes', async () => {
    const store = new DemandBoardStore(file)
    const posts = await store.list()
    expect(posts).toHaveLength(3)
    expect(posts.every(post => post.scope === 'local')).toBe(true)
    await store.vote(posts[2]!.id)
    expect((await store.list())[0]?.id).toBe(posts[2]!.id)
  })

  it('makes voting idempotent and unvote reversible', async () => {
    const store = new DemandBoardStore(file)
    const post = (await store.list())[0]!
    expect((await store.vote(post.id)).votes).toBe(1)
    const again = await store.vote(post.id)
    expect(again.votes).toBe(1)
    expect(again.voted).toBe(true)
    const removed = await store.unvote(post.id)
    expect(removed.votes).toBe(0)
    expect(removed.voted).toBe(false)
  })

  it('claims and releases one local demand idempotently', async () => {
    const store = new DemandBoardStore(file)
    const post = (await store.list())[0]!
    expect(post.claimed).toBe(false)
    expect((await store.claim(post.id)).claimed).toBe(true)
    expect((await store.claim(post.id)).claimed).toBe(true)
    expect((await store.releaseClaim(post.id)).claimed).toBe(false)
    expect((await store.releaseClaim(post.id)).claimed).toBe(false)
    const reopened = new DemandBoardStore(file)
    expect((await reopened.list()).find(item => item.id === post.id)?.claimed).toBe(false)
  })

  it('persists votes and new posts across store instances', async () => {
    const first = new DemandBoardStore(file)
    const seed = (await first.list())[0]!
    await first.vote(seed.id)
    const created = await first.create({ title: '按模式记忆', body: '希望每个模式独立记忆。', category: 'feature' })
    const second = new DemandBoardStore(file)
    const posts = await second.list()
    expect(posts.find(post => post.id === seed.id)?.votes).toBe(1)
    expect(posts.find(post => post.id === created.id)?.title).toBe('按模式记忆')
    expect((await second.list({ category: 'skill' })).every(post => post.category === 'skill')).toBe(true)
  })

  it('moves one local demand through lifecycle statuses', async () => {
    const store = new DemandBoardStore(file)
    const post = (await store.list())[0]!
    expect((await store.setStatus(post.id, 'planned')).status).toBe('planned')
    expect((await store.setStatus(post.id, 'planned')).status).toBe('planned')
    expect((await store.setStatus(post.id, 'done')).status).toBe('done')
    const reopened = new DemandBoardStore(file)
    expect((await reopened.list()).find(item => item.id === post.id)?.status).toBe('done')
    await expect(store.setStatus('missing', 'done')).rejects.toThrow(/不存在/u)
  })

  it('rejects invalid posts', async () => {
    const store = new DemandBoardStore(file)
    await expect(store.create({ title: '', body: 'x', category: 'feature' })).rejects.toThrow(/标题/u)
    await expect(store.create({ title: 'x', body: '', category: 'feature' })).rejects.toThrow(/正文/u)
    await expect(store.vote('missing')).rejects.toThrow(/不存在/u)
  })
})
