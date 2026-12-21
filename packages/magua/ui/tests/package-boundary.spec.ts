import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

interface Manifest {
  readonly dsh?: { readonly client?: { readonly inject?: readonly string[] } }
}

describe('Magua UI package boundary', () => {
  it('does not inject the upstream sidebar shell it replaces', () => {
    const manifest = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')) as Manifest
    // MaguaSidebar registers the `sidebar` slot itself; the only upstream
    // sidebar reference is the type-only contract import. Injecting the shell
    // would request the row Magua disables in the web bundle.
    expect(manifest.dsh?.client?.inject ?? []).not.toContain('@deepseek-ai/dsh-client-ui-sidebar')
  })
})
