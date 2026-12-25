import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const web = new URL('../resources/companion/web/', import.meta.url)
const input = readFileSync(new URL('windows-input.js', web), 'utf8')
const html = readFileSync(new URL('index.html', web), 'utf8')

function listener(windows) {
  let handler
  const window = { MaguaNative: { windows }, addEventListener(type, fn, capture) {
    assert.equal(type, 'keydown')
    assert.equal(capture, true)
    handler = fn
  } }
  runInNewContext(input, { window })
  return handler
}

test('Windows loads its capture handler before the role conversation starts', () => {
  assert.match(html, /src="windows-input\.js"[\s\S]+src="app\.js"/)
  assert.equal(listener(false), undefined)
  assert.equal(typeof listener(true), 'function')
})

test('IME commits and auto-repeat cannot submit a draft, while normal typing and Shift+Enter still work', () => {
  const keydown = listener(true)
  function dispatch(fields = {}, id = 'draft') {
    const handled = []
    keydown({
      key: 'Enter', composedPath: () => [{ id }], ...fields,
      stopImmediatePropagation() { handled.push('stop') },
      preventDefault() { handled.push('prevent') },
    })
    return handled
  }
  assert.deepEqual(dispatch({ isComposing: true }), ['stop'])
  assert.deepEqual(dispatch({ isComposing: false, keyCode: 229 }), ['stop'])
  assert.deepEqual(dispatch({ repeat: true }), ['stop', 'prevent'])
  assert.deepEqual(dispatch({ shiftKey: true, repeat: true }), [])
  assert.deepEqual(dispatch({ key: 'a', keyCode: 229 }), [])
  assert.deepEqual(dispatch({ keyCode: 229 }, 'search'), [])
  assert.deepEqual(dispatch(), [])
})
