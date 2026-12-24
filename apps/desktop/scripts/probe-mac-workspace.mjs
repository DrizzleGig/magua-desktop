import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, writeFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { macWorkspaceCommand } from '../src/mac-workspace-command.ts'

assert.equal(process.platform, 'darwin')
const base = mkdtempSync(join(tmpdir(), 'Magua preview '))
const accounts = join(base,'Magua Mac 2 Preview Accounts')
const registry = join(accounts,'first-account','registry')
const guest = join(base,'Magua Mac 2 Preview','registry')
const other = join(accounts,'second','registry')
const own = join(registry, 'workspaces', 'ws-novel')
const peer = join(registry, 'workspaces', 'ws-fanfic')
const partitions = join(registry, 'renderer-storage')
for (const path of [own,peer,partitions,guest,other,accounts]) {
  mkdirSync(path,{recursive:true})
  writeFileSync(join(path,'sample'),'sample')
}
symlinkSync(peer,join(own,'link'))
assert.throws(()=>macWorkspaceCommand(registry,'../ws-novel',process.execPath,[]))
const probe = `
  const fs=require('node:fs'), assert=require('node:assert/strict'), {join}=require('node:path')
  const own=process.argv[1]
  assert.equal(fs.readFileSync(join(own,'sample'),'utf8'),'sample')
  fs.writeFileSync(join(own,'result'),'own')
  for(const dir of process.argv.slice(2)){
    assert.throws(()=>fs.readFileSync(join(dir,'sample')), {code:/^E(PERM|ACCES)$/})
    assert.throws(()=>fs.writeFileSync(join(dir,'other'),'outside'), {code:/^E(PERM|ACCES)$/})
  }
`
const cmd = macWorkspaceCommand(registry, 'ws-novel', process.execPath, ['-e',probe,own,peer,partitions,guest,other,accounts,join(own,'link')],base)
const child = spawnSync(cmd.executable,cmd.args,{encoding:'utf8'})
assert.equal(child.status,0,child.stderr)
console.log('Own files usable. Guest, sibling account, account selector, sibling workspace, symlink and partition access denied.')
