import { readFileSync } from 'node:fs'
import { buildSync } from 'esbuild'
import { clientBundle } from '../../client/tsdown.client.ts'

const desktop = JSON.parse(readFileSync(new URL('../../../apps/desktop/package.json', import.meta.url), 'utf8'))
const config = clientBundle(import.meta.dirname, ['lib/types/index.js'], { hostPhase: true })

// Build a self-contained worker. Project files are never inputs to the bundler.
export default (env: Parameters<typeof config>[0]) => config(env).map(face => {
  if (face.platform !== 'browser') return face
  const worker = buildSync({
    absWorkingDir: import.meta.dirname,
    entryPoints: ['lab/quickjs-worker.ts'],
    bundle: true, write: false, minify: true, target: 'es2023', platform: 'browser',
    loader: { '.wasm': 'binary' },
  }).outputFiles[0]!.text
  return { ...face, define: { ...face.define, __MAGUA_VERSION__: JSON.stringify(desktop.version), __MAGUA_RUNTIME__: JSON.stringify(desktop.maguaRuntimeVersion), __MAGUA_TRIAL_WORKER__: JSON.stringify(worker) } }
})
