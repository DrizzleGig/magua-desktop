// Only cache this scope's named UI resources. No API, user content or query strings.
const files=['./','index.html','app.js','book.js','bridge.js','friends.js','friends.css','app.css','magua.png','launcher-atlas.png','ferry.png','roleplay-scene.png','manifest.webmanifest']
const allowed=new Set(files.map(f=>new URL(f,self.registration.scope).href))
self.addEventListener('install',e=>e.waitUntil(caches.open(build).then(cache=>cache.addAll(files.map(f=>new Request(new URL(f,self.registration.scope),{cache:'reload'}))))))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const k of await caches.keys())if(k.startsWith('magua-try-static-')&&k!==build)await caches.delete(k)
  await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||!allowed.has(e.request.url))return
  e.respondWith(caches.open(build).then(async cache=>await cache.match(e.request)||fetch(e.request)))
})
