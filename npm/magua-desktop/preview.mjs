import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { once } from 'node:events'

const host = '127.0.0.1'
const types = {
  'index.html': 'text/html; charset=utf-8',
  'app.css': 'text/css', 'friends.css': 'text/css',
  'app.js': 'text/javascript', 'book.js': 'text/javascript',
  'bridge.js': 'text/javascript', 'friends.js': 'text/javascript',
  'manifest.webmanifest': 'application/manifest+json',
  'magua.png': 'image/png', 'magua-icon.png': 'image/png',
  'roleplay-scene.png': 'image/png', 'ferry.png': 'image/png',
  'launcher-atlas.png': 'image/png', 'DSH-LICENSE.txt': 'text/plain',
}

// Use one stable browser storage origin across restarts. Never fall back to
// a different port and present a returning author with an empty bookshelf.
export async function servePreview(port = 48321) {
  const server = createServer(async (req, res) => {
    const authority = host + ':' + server.address().port
    const name = req.url === '/' ? 'index.html' : req.url?.slice(1)
    if (req.headers.host !== authority || (req.headers.origin && req.headers.origin !== 'http://' + authority)) {
      return res.writeHead(403).end()
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end()
    if (!req.url.startsWith('/') || !Object.hasOwn(types, name)) return res.writeHead(404).end()
    try {
      const body = await readFile(new URL('./preview/' + name, import.meta.url))
      res.writeHead(200, {
        'Content-Type': types[name],
        'Content-Length': body.length,
        'Content-Security-Policy': "frame-ancestors 'none'",
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Referrer-Policy': 'no-referrer',
      })
      res.end(req.method === 'HEAD' ? undefined : body)
    } catch {
      res.writeHead(500).end()
    }
  })
  server.listen({ host, port, exclusive: true })
  await once(server, 'listening')
  return { server, url: 'http://' + host + ':' + server.address().port + '/' }
}
