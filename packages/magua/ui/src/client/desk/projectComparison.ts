import type { CreativeProjectInput } from '@magua/api-novel/types'

// The Host rewrites object key order on save. Lists, file paths and bytes must still match.
function sameFiles(a:Readonly<Record<string,string>>,b:Readonly<Record<string,string>>):boolean {
  const names=Object.keys(a)
  return names.length===Object.keys(b).length&&names.every(k=>Object.hasOwn(b,k)&&a[k]===b[k])
}

/** Compare the editor snapshot to the last saved project, ignoring only object key order. */
export function sameProject(a:CreativeProjectInput,b:CreativeProjectInput):boolean {
  if(a===b)return true
  const x=a.manifest,y=b.manifest
  return x.name===y.name && x.kind===y.kind && x.version===y.version && x.description===y.description
    && x.schemaVersion===y.schemaVersion && x.permissions.execution===y.permissions.execution
    && x.permissions.network===y.permissions.network && JSON.stringify(x.files)===JSON.stringify(y.files)
    && JSON.stringify(x.samples)===JSON.stringify(y.samples) && sameFiles(a.files,b.files) && sameFiles(a.samples,b.samples)
}
