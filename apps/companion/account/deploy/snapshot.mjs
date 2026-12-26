// Account service v1. Create and restore always use a new, private destination directory.
import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {createReadStream,lstatSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const schema=[
 'CREATE TABLE accounts (name TEXT PRIMARY KEY, uid TEXT UNIQUE, salt TEXT, verifier BLOB)',
 'CREATE TABLE tickets (digest TEXT PRIMARY KEY, uid TEXT, expires INTEGER)',
 'CREATE TABLE vaults (uid TEXT, mode TEXT, rev INTEGER, data TEXT, PRIMARY KEY(uid,mode))'
]
const dbName='accounts.sqlite'
function validate(db){
 const tables=db.prepare("SELECT sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all().map(row=>row.sql)
 if(JSON.stringify(tables)!==JSON.stringify(schema))throw Error('Unexpected account schema')
 if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Account integrity check failed')
 if(db.prepare('SELECT 1 FROM vaults v LEFT JOIN accounts a ON v.uid=a.uid WHERE a.uid IS NULL').get())throw Error('Missing account')
}
async function hash(file){
 const h=createHash('sha256')
 for await(const chunk of createReadStream(file))h.update(chunk)
 return h.digest('hex')
}
export async function snapshot(action,source,output){
 if(!['create','restore'].includes(action)||!source||!output)throw Error('Expected create <database> <new-folder> or restore <snapshot-folder> <new-folder>')
 const restore=action==='restore'
 const input=restore?join(source,dbName):source
 if(!lstatSync(input).isFile())throw Error('Expected a regular database file')
 if(restore){
   if(!lstatSync(source).isDirectory()||readdirSync(source).sort().join(',')!=='SHA256SUMS,accounts.sqlite'||
     !lstatSync(join(source,'SHA256SUMS')).isFile())throw Error('Expected a complete snapshot')
   if(readFileSync(join(source,'SHA256SUMS'),'utf8')!==await hash(input)+'  '+dbName+'\n')throw Error('Snapshot checksum mismatch')
 }
 const target=join(output,dbName)
 const src=new DatabaseSync(input,{readOnly:true})
 try{
   src.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=5000; BEGIN')
   validate(src)
   mkdirSync(output,{mode:0o700})
   const dst=new DatabaseSync(target)
   try{
     dst.exec('PRAGMA synchronous=FULL; BEGIN IMMEDIATE; '+schema.join(';'))
     // Copy only live accounts and their sealed snapshots. Leave online login sessions behind.
     for(const [table,fields] of [['accounts',['name','uid','salt','verifier']],['vaults',['uid','mode','rev','data']]]){
       const insert=dst.prepare('INSERT INTO '+table+' VALUES (?,?,?,?)')
       for(const row of src.prepare('SELECT * FROM '+table).iterate())insert.run(...fields.map(f=>row[f]))
     }
     dst.exec('COMMIT')
     validate(dst)
   }finally{dst.close()}
 }finally{src.close()}
 if(!restore)writeFileSync(join(output,'SHA256SUMS'),await hash(target)+'  '+dbName+'\n',{mode:0o600,flag:'wx',flush:true})
 return target
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 process.umask(0o077)
 await snapshot(...process.argv.slice(2))
 console.log('Account snapshot check passed. The new copy has no online sessions.')
}
