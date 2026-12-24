import { test } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { servePreview } from './preview.mjs'

async function start(t) {
  const site = await servePreview(0)
  t.after(() => new Promise(resolve => {
    site.server.close(resolve)
    site.server.closeAllConnections()
  }))
  return site
}

test('only package assets are served on the loopback address', async t => {
  const { server, url } = await start(t)
  assert.equal(server.address().address, '127.0.0.1')
  const page = await fetch(url)
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  const html = await page.text()
  assert.doesNotMatch(html, /sync\.maguanovel|privateAlpha/)
  for (const [, asset] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const item = await fetch(url + asset)
    assert.equal(item.status, 200, asset)
    assert.ok((await item.arrayBuffer()).byteLength > 0)
  }
  for (const name of ['cli.mjs', 'package.json', 'offline.js', 'constructor', '%2e%2e%2fpackage.json', 'app.js?file=1']) {
    const item = await fetch(url + name)
    assert.equal(item.status, 404, name)
    await item.text()
  }
  assert.equal((await fetch(url, { method: 'POST' })).status, 405)
  assert.equal((await fetch(url, { headers: { Origin: 'https://example.org' } })).status, 403)
  const badHost = await new Promise((resolve, reject) => {
    const req = request(url, { headers: { Host: 'example.org' } }, res => {
      res.resume()
      res.once('end', () => resolve(res.statusCode))
    })
    req.on('error', reject)
    req.end()
  })
  assert.equal(badHost, 403)
})

test('a busy port cannot silently switch the author to a different storage origin', async t => {
  const { server } = await start(t)
  await assert.rejects(servePreview(server.address().port), { code: 'EADDRINUSE' })
})
