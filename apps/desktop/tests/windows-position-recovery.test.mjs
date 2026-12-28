import { test } from 'node:test'
import assert from 'node:assert/strict'
import { watchWritingPosition, createWritingCheckpoint } from '../src/windows-writing-position.ts'

function setup(notify) {
  const store = new Map([
    ['magua.selectedBook', 'b'], ['magua.author.chapter.b', 'two'],
    ['magua.author.position.two', '8'], ['magua.author.position.one', '65551'],
  ])
  const timers = new Map()
  let n = 0
  const view = Object.assign(new EventTarget(), {
    localStorage: { getItem: k => store.get(k) ?? null },
    setTimeout(fn, ms) { assert.equal(ms, 350); timers.set(++n, fn); return n },
    clearTimeout(id) { timers.delete(id) },
  })
  const done = watchWritingPosition(view, notify)
  const tick = () => {
    const run = [...timers.values()]
    timers.clear()
    for (const fn of run) fn()
  }
  return { view, done, store, tick, fire: type => view.dispatchEvent(new Event(type)) }
}

test('saved text requests an immediate position flush without sending manuscript data', () => {
  const calls = []
  const { fire, tick, store, done } = setup(async (...args) => { calls.push(args); return true })
  fire('pointerup')
  fire('keyup')
  assert.deepEqual(calls, [])
  fire('magua:chapter-saved')
  tick()
  assert.deepEqual(calls, [[]])
  fire('keyup')
  tick()
  assert.equal(calls.length, 1)
  store.set('magua.author.chapter.b', 'one')
  fire('pointerup')
  tick()
  store.set('magua.author.position.one', '65552')
  fire('keyup')
  tick()
  assert.deepEqual(calls, [[], [], []])
  done()
  fire('magua:chapter-saved')
  tick()
  assert.equal(calls.length, 3)
})

test('unfinished composition, unavailable storage and teardown leave no pending write', async () => {
  let n = 0
  const { view, fire, tick, done } = setup(async () => { n++; throw Error('closed') })
  fire('pointerup')
  fire('compositionstart')
  fire('keyup')
  fire('magua:chapter-saved')
  fire('blur')
  tick()
  assert.equal(n, 0)
  fire('compositionend')
  tick()
  await Promise.resolve()
  assert.equal(n, 1)
  fire('blur')
  assert.equal(n, 2)
  view.localStorage.getItem = () => { throw Error('storage unavailable') }
  fire('magua:chapter-saved')
  fire('keyup')
  done()
  tick()
  assert.equal(n, 2)
})

test('workspace and session checks limit bursts and retry the latest caret', async () => {
  let t = 0, n = 0
  const checkpoint = createWritingCheckpoint(() => t)
  const session = { flushStorageData() { n++ } }
  for (const mode of ['fanfic', 'creative', 'roleplay', 'agent', undefined]) assert.equal(checkpoint(mode, session), false)
  assert.equal(n, 0)
  const { fire, tick, store, done } = setup(async () => checkpoint('novel', session))
  fire('magua:chapter-saved')
  store.set('magua.author.position.two', '20')
  fire('magua:chapter-saved')
  await Promise.resolve()
  assert.equal(n, 1)
  assert.equal(checkpoint('novel', { ...session }), true)
  t = 350
  tick()
  assert.equal(n, 3)
  assert.equal(checkpoint('novel', { flushStorageData() { throw Error('closed') } }), false)
  done()
})

test('a missing selection, late reply or failed position call never selects a book', async () => {
  const waiting = Promise.withResolvers()
  let calls = 0
  const { fire, tick, store, done } = setup(async () => ++calls === 1 ? waiting.promise : true)
  store.delete('magua.selectedBook')
  fire('magua:chapter-saved')
  assert.equal(calls, 0)
  store.set('magua.selectedBook', 'b')
  fire('magua:chapter-saved')
  fire('magua:chapter-saved')
  waiting.resolve('busy')
  await new Promise(resolve => setImmediate(resolve))
  fire('keyup')
  tick()
  assert.equal(calls, 2)
  assert.equal(store.get('magua.author.chapter.b'), 'two')
  done()
})
