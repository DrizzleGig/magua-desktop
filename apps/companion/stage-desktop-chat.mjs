// Feed all platforms the same compiled conversation code, independent of phone-only bridges.
import {copyFileSync,mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
const here=import.meta.dirname
const out=join(mkdtempSync(join(tmpdir(),'magua-desktop-ui-')),'web')
execFileSync(process.execPath,[join(here,'bundle-2.mjs'),'public',out],{env:{...process.env,MAGUA_ACCOUNT_API:''}})
const destination=resolve(here,'../desktop/resources/companion')
for(const name of ['friends.js','friends.css','DSH-LICENSE.txt'])copyFileSync(join(out,name),join(destination,'web',name))
for(const name of ['friend-record.mjs','friends/album.mjs','friends/growth.mjs','friends/natural.mjs','friends/stickers.mjs','friends/persona.mjs','friends/library.mjs','friends/backup.mjs','friends/recovery.mjs','account/ticket.mjs','account/projection.mjs','account/sync.mjs','account/chapters.mjs','account/transfer.mjs','stream.mjs']){
 copyFileSync(join(here,name),join(destination,name))
}
