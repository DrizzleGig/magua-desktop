import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const child = spawn(process.execPath, [
  join(root, 'node_modules', 'vitest', 'vitest.mjs'),
  'run', 'packages/magua', 'apps/desktop', 'packages/bundle/web-app/tests', 'packages/sandbox/sandbox-windows-acl/tests',
  '--maxWorkers=1',
  ...process.argv.slice(2),
], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, DSH_COVERAGE_TEST_TIMEOUT_MS: process.env.DSH_COVERAGE_TEST_TIMEOUT_MS ?? '20000' },
})
child.on('exit', (code, signal) => {
  if (signal !== null) process.kill(process.pid, signal)
  process.exit(code ?? 1)
})
