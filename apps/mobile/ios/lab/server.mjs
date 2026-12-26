// Standalone service. Bind loopback only. Production ingress must terminate HTTPS.
import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {scrypt,randomBytes,randomUUID,createHash,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'

const derive=promisify(scrypt)
const hash=value=>createHash('sha256').update(value).digest('hex')
const nonce=()=>randomBytes(32).toString('base64url')
const origins=new Set(['https://maguanovel.com','https://appassets.androidplatform.net','null'])
const maxBody=11500000
function ensure(ok,status=400){if(!ok)throw Object.assign(Error(),{status})}
// The sealed directory publishes references to committed chapter rows.
// A failed compare-and-swap cannot publish a partial chapter list.
const maxParts=8192
const tagPattern=/^[A-Za-z0-9+/]{43}=$/
const sealed=value=>typeof value==='string'&&value.length>38&&value.length<maxStored&&/^[A-Za-z0-9+/]+=*$/.test(value)
const tagOf=data=>createHash('sha256').update(JSON.stringify(data)).digest('base64')

// Only complete revisions enter vaults. The separate, expiring upload spool
// can be discarded without touching an account snapshot or login tickets.
const blockSize=1024*1024
const maxStaged=38*blockSize
const maxStored=36*blockSize
// The new quota applies to live chapter ciphertext, not a serialized shelf.
const maxLibrary=128*blockSize
const isLarge=value=>value?.large===true
function spool(path){
 let db
 function open(){
   if(!db){
     db=new DatabaseSync(path===':memory:'?path:path+'.incoming')
     db.exec('PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;'+
       'CREATE TABLE IF NOT EXISTS incoming(uid TEXT,base INTEGER,tag TEXT,slot INTEGER,body TEXT,expires INTEGER,PRIMARY KEY(uid,base,tag,slot))')
   }
   return db
 }
 function batches(){
   const sql=open()
   sql.exec('CREATE TABLE IF NOT EXISTS staged(uid TEXT,base INTEGER,key TEXT,body TEXT,n INTEGER,expires INTEGER,PRIMARY KEY(uid,base,key))')
   return sql
 }
 const clear=uid=>{
   if(!db)return
   db.prepare('DELETE FROM incoming WHERE uid=?').run(uid)
   batches().prepare('DELETE FROM staged WHERE uid=?').run(uid)
 }
 function page(b,uid){
   const sql=batches()
   sql.prepare('DELETE FROM staged WHERE expires<=? OR (uid=? AND base<>?)').run(Date.now(),uid,b.base)
   if(b.action==='novelHave'){
     return {rev:b.base,keys:sql.prepare('SELECT key FROM staged WHERE uid=? AND base=?').all(uid,b.base).map(row=>row.key)}
   }
   const entries=b.tag?accept({...b,action:'syncNovel'},uid):b.parts
   const parts=chapterSet(entries,null,true)
   const insert=sql.prepare('INSERT OR IGNORE INTO staged VALUES(?,?,?,?,?,?)')
   sql.exec('BEGIN IMMEDIATE')
   try{
     for(const [key,body] of Object.entries(parts))insert.run(uid,b.base,key,body,body.length,Date.now()+7*86400000)
     const usage=sql.prepare('SELECT count(*) AS items,sum(n) AS bytes FROM staged WHERE uid=?').get(uid)
     ensure(usage.items<=2*maxParts&&usage.bytes<=2*maxLibrary,413)
     sql.exec('COMMIT')
   }catch(error){sql.exec('ROLLBACK');throw error}
   return {rev:b.base}
 }
 function staged(uid,base,key){
   const row=batches().prepare('SELECT body FROM staged WHERE uid=? AND base=? AND key=? AND expires>?').get(uid,base,key,Date.now())
   ensure(row&&sealed(row.body)&&tagOf(row.body)===key,409)
   return row.body
 }
 function accept(b,uid){
   const {base,tag,count,slot,chunk}=b
   ensure(typeof tag==='string'&&tagPattern.test(tag)&&Number.isSafeInteger(count)&&count>0&&count<=maxStaged/blockSize)
   const db=open()
   db.prepare('DELETE FROM incoming WHERE expires<=? OR (uid=? AND base<>?)').run(Date.now(),uid,base)
   const slots=()=>db.prepare('SELECT slot FROM incoming WHERE uid=? AND base=? AND tag=? ORDER BY slot').all(uid,base,tag).map(x=>x.slot)
   if(b.action==='novelStage'){
     if(chunk===undefined)return {rev:base,slots:slots()}
     ensure(Number.isSafeInteger(slot)&&slot>=0&&slot<count&&typeof chunk==='string'&&chunk.length>0&&
       chunk.length<=blockSize&&(slot===count-1||chunk.length===blockSize)&&/^[\x20-\x7e]+$/.test(chunk))
     const uploads=db.prepare('SELECT tag,MAX(expires) AS expiry FROM incoming WHERE uid=? GROUP BY tag ORDER BY expiry').all(uid)
     if(uploads.length>=2&&!uploads.some(row=>row.tag===tag))
       db.prepare('DELETE FROM incoming WHERE uid=? AND tag=?').run(uid,uploads[0].tag)
     db.prepare('INSERT OR REPLACE INTO incoming VALUES(?,?,?,?,?,?)').run(uid,base,tag,slot,chunk,Date.now()+7*86400000)
     return {rev:base,slot}
   }
   ensure(b.action==='syncNovel'&&b.parts===undefined)
   const rows=db.prepare('SELECT slot,body FROM incoming WHERE uid=? AND base=? AND tag=? ORDER BY slot').all(uid,base,tag)
   ensure(rows.length===count&&rows.every((row,i)=>row.slot===i),409)
   const raw=rows.map(row=>row.body).join('')
   ensure(raw.length<=maxStaged&&tagOf(raw)===tag,409)
   try{return JSON.parse(raw)}catch{ensure(false)}
 }
 return {accept,clear,page,staged,close:()=>db?.close()}
}

// Large shelves keep chapter ciphertext in account-scoped rows so a read
// never needs to load a multi-megabyte manuscript for a single block.
function largePage(b,uid,rev,saved,db){
 ensure(isLarge(saved)&&b.base===rev&&Array.isArray(b.keys)&&b.keys.length&&b.keys.length<=maxParts,409)
 ensure(Number.isSafeInteger(b.offset)&&b.offset>=0)
 const slice=db.prepare("SELECT substr(CAST(data AS BLOB),?,?) AS chunk FROM vaults WHERE uid=? AND mode=?")
 let skip=b.offset,left=blockSize,total=0
 const rows=[],seen=new Set()
 for(const key of b.keys){
   ensure(typeof key==='string'&&tagPattern.test(key)&&!seen.has(key))
   seen.add(key)
   const length=saved.parts[key]
   ensure(Number.isSafeInteger(length)&&length>0,409)
   total+=length
   if(skip>=length){skip-=length;continue}
   if(!left)continue
   const take=Math.min(left,length-skip)
   const bytes=slice.get(skip+1,take,uid,'chapter:'+key)?.chunk
   ensure(bytes?.length===take,409)
   rows.push([key,Buffer.from(bytes).toString('ascii')])
   left-=take
   skip=0
 }
 ensure(rows.length&&total<=maxStored,409)
 return {rev,offset:b.offset,rows,total}
}

function chapterSet(parts,previous,large){
 ensure(Array.isArray(parts)&&parts.length<=maxParts)
 const live=Object.create(null)
 let bytes=0
 for(const entry of parts){
   ensure(Array.isArray(entry)&&(entry.length===1||entry.length===2))
   const [key,cipher]=entry
   ensure(typeof key==='string'&&tagPattern.test(key)&&!Object.hasOwn(live,key))
   if(entry.length===2){
     ensure(sealed(cipher)&&(large||cipher.length<11200000)&&tagOf(cipher)===key)
     live[key]=cipher
   }else{
     ensure(previous&&Object.hasOwn(previous,key),409)
     live[key]=previous[key]
   }
   bytes+=typeof live[key]==='number'?live[key]:live[key].length
   ensure(bytes<=(large?maxStored:12582912),413)
 }
 return live
}

function fetchChapters(keys,parts,rev){
 ensure(Array.isArray(keys)&&keys.length>0&&keys.length<=maxParts)
 const found=Object.create(null)
 for(const key of keys){
   ensure(typeof key==='string'&&tagPattern.test(key)&&!Object.hasOwn(found,key))
   ensure(Object.hasOwn(parts,key),409)
   found[key]=parts[key]
 }
 return {rev,parts:found}
}

export function service(path,{signup=false,quota=100,proxy=false,chapters=false,delta=false,pages=delta,large=pages}={}){
 pages=pages||delta
 large=large||pages
 const db=new DatabaseSync(path)
 db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;')
 db.exec('CREATE TABLE IF NOT EXISTS accounts (name TEXT PRIMARY KEY, uid TEXT UNIQUE, salt TEXT, verifier BLOB);'+
  'CREATE TABLE IF NOT EXISTS tickets (digest TEXT PRIMARY KEY, uid TEXT, expires INTEGER);'+
  'CREATE TABLE IF NOT EXISTS vaults (uid TEXT, mode TEXT, rev INTEGER, data TEXT, PRIMARY KEY(uid,mode));')
 const one=(sql,...args)=>db.prepare(sql).get(...args)
 const run=(sql,...args)=>db.prepare(sql).run(...args)
 const counters=new Map()
 let hashing=0,active=0
 function throttle(key,limit){
   const minute=Math.floor(Date.now()/60000)
   if(counters.get(key)?.minute!==minute)counters.set(key,{minute,count:0})
   ensure(++counters.get(key).count<=limit,429)
   if(counters.size>5000)for(const [k,v] of counters)if(v.minute!==minute)counters.delete(k)
 }
 // Only a server operator can opt an unmigrated shelf into split writes.
 // Existing split shelves remain readable across a rollout pause.
 function splitVault(uid){
   return !!one("SELECT 1 AS yes FROM vaults WHERE uid=? AND mode='novel' AND substr(data,1,1)='{'",uid)
 }
 function largeVault(uid){
   return !!one("SELECT 1 AS yes FROM vaults WHERE uid=? AND mode='novel' AND substr(data,1,13)='{\"large\":true'",uid)
 }
 function pagedVault(uid){
   return !!one("SELECT 1 AS yes FROM vaults WHERE uid=? AND mode='novel' AND substr(data,1,26)='{\"large\":true,\"paged\":true'",uid)
 }
 function deltaVault(uid){
   const prefix='{"large":true,"paged":true,"pieces":true'
   return !!one("SELECT 1 AS yes FROM vaults WHERE uid=? AND mode='novel' AND substr(data,1,?)=?",uid,prefix.length,prefix)
 }
 const incoming=spool(path)
 function publish(uid,rev,saved,value){
   // Guard both the metadata and its payload rows with the same revision.
   db.exec('BEGIN IMMEDIATE')
   try{
     if(isLarge(value)){
       const sizes=Object.create(null)
       let bytes=0
       for(const [key,entry] of Object.entries(value.parts)){
         const cipher=entry===null?incoming.staged(uid,rev,key):entry
         if(typeof cipher==='number'){
           ensure(isLarge(saved)&&saved.parts[key]===cipher,409)
           sizes[key]=cipher
           ensure(one('SELECT 1 FROM vaults WHERE uid=? AND mode=?',uid,'chapter:'+key),409)
         }else{
           sizes[key]=cipher.length
           run('INSERT OR REPLACE INTO vaults VALUES(?,?,?,?)',uid,'chapter:'+key,rev+1,cipher)
         }
         bytes+=sizes[key]
         ensure(bytes<=(value.paged?maxLibrary:maxStored),413)
       }
       if(isLarge(saved))for(const key of Object.keys(saved.parts)){
         if(!Object.hasOwn(sizes,key))run('DELETE FROM vaults WHERE uid=? AND mode=?',uid,'chapter:'+key)
       }
       value={large:true,...value,parts:sizes}
     }
     const encoded=JSON.stringify(value)
     ensure(encoded.length<=16*1024*1024,413)
     const r=run("INSERT INTO vaults VALUES(?,'novel',?,?) ON CONFLICT(uid,mode) DO UPDATE SET rev=excluded.rev,data=excluded.data WHERE vaults.rev=?",uid,rev+1,encoded,rev)
     ensure(r.changes===1,409)
     db.exec('COMMIT')
   }catch(error){db.exec('ROLLBACK');throw error}
   // A cleanup failure must never turn an already committed write into a retry.
   try{incoming.clear(uid)}catch{/* expired staging is reclaimed on the next upload */}
   return {rev:rev+1}
 }
 function novelRequest(b,uid){
   ensure(b.mode==='novel'&&Number.isSafeInteger(b.base)&&b.base>=0)
   const current=one("SELECT rev FROM vaults WHERE uid=? AND mode='novel'",uid)?.rev||0
   const migrated=largeVault(uid)
   const paged=migrated&&pagedVault(uid)
   if(paged&&b.pages!==1)return {upgradeRequired:'pages'}
   const pieces=paged&&deltaVault(uid)
   if(pieces&&b.delta!==1)return {upgradeRequired:'delta'}
   // The feature is negotiated on the exact write base, including for an
   // offline ticket issued before another device converted the same shelf.
   const canSplit=(pieces||delta)&&b.delta===1&&b.pages===1
   const capabilities=canSplit?{delta:1}:{}
   if(b.action==='novelHave'||b.action==='novelPut'){
     ensure((pages||paged)&&b.pages===1&&b.large===1,426)
     ensure(b.base===current,409)
     return incoming.page(b,uid)
   }
   if(migrated&&b.large!==1)return {upgradeRequired:'large'}
   const allowed=large||migrated
   if(b.action==='novelStage'){
     ensure(allowed&&b.large===1,426)
     ensure(b.base===current,409)
     return incoming.accept(b,uid)
   }
   if(b.action==='syncNovel'&&b.data===undefined&&!b.inspect&&b.base===current){
     if(!chapters&&!large&&!splitVault(uid))return {upgradeRequired:'novel'}
     return {rev:current}
   }
   const row=one("SELECT rev,data FROM vaults WHERE uid=? AND mode='novel'",uid)
   const rev=row?.rev||0
   const saved=row?.data.startsWith('{')?JSON.parse(row.data):null
   if(isLarge(saved)&&b.large!==1)return {upgradeRequired:'large'}
   if(!saved&&!chapters&&!large)return {upgradeRequired:'novel'}
   if(b.action==='novelRead')return largePage(b,uid,rev,saved,db)
   if(b.action==='novelParts'){
     ensure(saved&&!isLarge(saved)&&rev===b.base&&b.data===undefined,409)
     return fetchChapters(b.keys,saved.parts,rev)
   }
   const info=isLarge(saved)?{large:1,...(saved.paged?{paged:1}:{})}:{}
   if(b.base!==rev){
     ensure(b.base<rev,409)
     if(!saved)return row
     const result={rev,novelSync:2,data:saved.head,...info}
     if(b.base<saved.since)result.index=saved.index
     // Older encrypted catalogs have no per-chapter sizes. Supply only
     // ciphertext lengths so an upgraded library can still batch those reads.
     if(saved.paged)result.sizes=saved.parts
     return result
   }
   if(b.data===undefined){
     if(saved&&b.inspect===true)return {rev,novelSync:2,data:saved.head,...info,...capabilities}
     if(row&&b.inspect===true)return {rev,novelSync:1,data:row.data,...capabilities}
     return {rev,...capabilities}
   }
   ensure(!b.inspect&&sealed(b.data)&&b.data.length<=3000000)
   let value
   if(b.index===undefined){
     ensure(saved&&Array.isArray(b.parts)&&!b.parts.length&&!b.tag)
     value={...saved,head:b.data}
   }else if(b.paged===true){
     ensure((pages||paged)&&b.pages===1&&b.large===1,426)
     ensure(sealed(b.index)&&b.index.length<=3000000&&!b.tag&&Array.isArray(b.parts)&&b.parts.length<=maxParts)
     const parts=Object.create(null)
     for(const ref of b.parts){
       ensure(Array.isArray(ref)&&ref.length===1)
       const [key]=ref
       ensure(typeof key==='string'&&tagPattern.test(key)&&!Object.hasOwn(parts,key))
       parts[key]=saved?.parts[key]??null
     }
     ensure(b.pieces!==true||canSplit,426)
     value={large:true,paged:true,...(pieces||b.pieces===true?{pieces:true}:{}),head:b.data,index:b.index,since:rev+1,parts}
   }else{
     ensure(!paged,426)
     ensure(sealed(b.index)&&b.index.length<=3000000)
     const expanded=isLarge(saved)||b.expand===true
     if(expanded||b.tag)ensure(allowed&&b.large===1,426)
     const entries=b.tag?incoming.accept(b,uid):b.parts
     const parts=chapterSet(entries,saved?.parts,expanded)
     value={...(expanded?{large:true}:{}),head:b.data,index:b.index,since:rev+1,parts}
   }
   return publish(uid,rev,saved,value)
 }
 async function dispatch(b,ip){
   if(b.action==='availability'){
     const state={protocol:'magua-account-v1',signup:signup&&one('SELECT count(*) AS n FROM accounts').n<quota}
     if(b.roleplaySync===2)state.roleplaySync=2
     return state
   }
   if(['register','login'].includes(b.action)){
     ensure(typeof b.name==='string'&&/^[a-z0-9_]{4,32}$/.test(b.name))
     ensure(typeof b.password==='string'&&b.password.length>=12&&b.password.length<=128)
     throttle('auth'+ip,16);throttle('name'+b.name,10)
     const create=b.action==='register'
     if(create)ensure(signup,403)
     const found=one('SELECT * FROM accounts WHERE name=?',b.name)
     const salt=found?.salt||nonce()
     ensure(hashing<2,429)
     hashing++
     let proof
     try{proof=await derive(b.password,salt,32,{N:131072,r:8,p:1,maxmem:176*1024*1024})}
     finally{hashing--}
     const uid=found?.uid||randomUUID()
     if(create){
       ensure(!found,409)
       ensure(one('SELECT count(*) AS n FROM accounts').n<quota,429)
       ensure(run('INSERT OR IGNORE INTO accounts VALUES(?,?,?,?)',b.name,uid,salt,proof).changes,409)
     }else ensure(found&&timingSafeEqual(proof,found.verifier),401)
     const token=nonce()
     run('DELETE FROM tickets WHERE expires<=?',Date.now())
     run('INSERT INTO tickets VALUES (?,?,?)',hash(token),uid,Date.now()+7*86400000)
     if(pages||pagedVault(uid))return {uid,token,salt,novelSync:2,novelLarge:1,novelPages:1}
     if(large||largeVault(uid))return {uid,token,salt,novelSync:2,novelLarge:1}
     if(chapters||splitVault(uid))return {uid,token,salt,novelSync:2}
     return {uid,token,salt}
   }
   ensure(typeof b.token==='string'&&b.token.length===43,401)
   const digest=hash(b.token)
   const uid=one('SELECT uid FROM tickets WHERE digest=? AND expires>?',digest,Date.now())?.uid
   ensure(uid,401)
   if(b.action==='logout'){run('DELETE FROM tickets WHERE digest=?',digest);return {}}
   if(b.action==='revokeOthers'){
     run('DELETE FROM tickets WHERE uid=? AND digest<>?',uid,digest)
     return {}
   }
   // A v1 reader can fork the conversation as soon as it receives a
   // conflicting revision. Reject before returning even the encrypted vault.
   if(b.action==='sync'&&b.mode==='roleplay')return {upgradeRequired:true}
   if(['syncNovel','novelParts','novelRead','novelStage','novelHave','novelPut'].includes(b.action))return novelRequest(b,uid)
   const novel=b.action==='sync'&&b.mode==='novel'
   if(novel&&splitVault(uid))return {upgradeRequired:'novel'}
   const chat=b.action==='syncRoleplay'&&b.mode==='roleplay'
   ensure((novel||chat)&&Number.isSafeInteger(b.base)&&b.base>=0)
   const current=one('SELECT rev FROM vaults WHERE uid=? AND mode=?',uid,b.mode)?.rev||0
   if(current!==b.base){
     ensure(current>b.base,409)
     return one('SELECT rev,data FROM vaults WHERE uid=? AND mode=?',uid,b.mode)
   }
   if(b.data===undefined)return {rev:current}
   ensure(typeof b.data==='string'&&b.data.length>38&&b.data.length<11200000&&/^[A-Za-z0-9+/=]+$/.test(b.data))
   const r=run("INSERT INTO vaults VALUES(?,?,?,?) ON CONFLICT(uid,mode) DO UPDATE SET rev=excluded.rev,data=excluded.data WHERE vaults.rev=? AND substr(vaults.data,1,1)<>'{'",uid,b.mode,current+1,b.data,current)
   ensure(r.changes===1,409)
   return {rev:current+1}
 }
 const server=createServer({requestTimeout:30000,headersTimeout:10000},async(req,res)=>{
   res.setHeader('Cache-Control','no-store')
   res.setHeader('Content-Type','application/json')
   res.setHeader('X-Content-Type-Options','nosniff')
   if(++active>12){active--;res.writeHead(503).end('{}');return}
   try{
     ensure(req.url==='/account/v1',404)
     const origin=req.headers.origin
     if(origin){
       ensure(origins.has(origin),403)
       res.setHeader('Vary','Origin')
       res.setHeader('Access-Control-Allow-Origin',origin)
       res.setHeader('Access-Control-Allow-Headers','Content-Type')
       res.setHeader('Access-Control-Allow-Methods','POST')
     }
     if(req.method==='OPTIONS'){res.writeHead(204).end();return}
     ensure(req.method==='POST'&&req.headers['content-type']==='application/json')
     const ip=proxy?req.headers['x-real-ip']:req.socket.remoteAddress
     ensure(typeof ip==='string'&&ip.length<=64)
     throttle(ip,240)
     let n=0
     const chunks=[]
     ensure(Number(req.headers['content-length']||0)<=maxBody,413)
     for await(const bytes of req){n+=bytes.length;ensure(n<=maxBody,413);chunks.push(bytes)}
     let data
     try{data=JSON.parse(Buffer.concat(chunks).toString())}catch{ensure(false)}
     ensure(data&&typeof data==='object')
     const result=await dispatch(data,ip)
     if(result.upgradeRequired){
       const code=result.upgradeRequired==='delta'?'NOVEL_DELTA_REQUIRED':result.upgradeRequired==='pages'?'NOVEL_PAGES_REQUIRED':result.upgradeRequired==='large'?'NOVEL_LARGE_REQUIRED':result.upgradeRequired==='novel'?'NOVEL_UPGRADE_REQUIRED':'ROLEPLAY_UPGRADE_REQUIRED'
       res.writeHead(426).end(JSON.stringify({code}))
       return
     }
     res.end(JSON.stringify(result))
   }catch(e){res.writeHead(e.status||500).end('{}')}
   finally{active--}
 })
 server.once('close',()=>{incoming.close();db.close()})
 return server
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 process.umask(0o077)
 if(!process.env.MAGUA_ACCOUNT_DB)throw Error('Specify a dedicated MAGUA_ACCOUNT_DB')
 const server=service(process.env.MAGUA_ACCOUNT_DB,{signup:process.env.MAGUA_SIGNUP==='yes',proxy:process.env.MAGUA_PROXY==='yes',delta:process.env.MAGUA_NOVEL_DELTA==='yes',chapters:process.env.MAGUA_NOVEL_CHAPTERS==='yes',pages:process.env.MAGUA_NOVEL_PAGES==='yes',large:process.env.MAGUA_NOVEL_LARGE==='yes'||process.env.MAGUA_NOVEL_PAGES==='yes'})
 server.listen(43129,'127.0.0.1')
}
