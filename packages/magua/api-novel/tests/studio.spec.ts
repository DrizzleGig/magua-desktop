/** Contract tests for non-mutating discussions and complete project-file suggestions. */
import { describe, expect, it, vi } from 'vitest'
import { consultStudio } from '../src/studio.ts'
import type { StudioRequest } from '../src/types.ts'

const selection = { provider: 'test', model: 'text', reasoningEffort: 'medium' }
const input: StudioRequest = {
  kind: 'fanfic', label: '归航', text: '他把车票折进袖口。', previous: '', question: '母亲知道吗？',
}
const delta = { type: 'text-delta', text: '她看见了半张票。' }
const stop = { type: 'finish', reason: { kind: 'stop' } }

describe('workbench consultation', () => {
  it('passes the exact route and explicit scope, returning only visible text', async () => {
    const stream = vi.fn<Parameters<typeof consultStudio>[0]['stream']>(async function* () {
      yield { type: 'reasoning-delta', text: 'hidden' }
      yield delta
      yield stop
    })
    await expect(consultStudio({ stream }, selection, input)).resolves.toBe(delta.text)
    const [request] = stream.mock.calls[0]!
    expect(request).toMatchObject(selection)
    expect(request.system).toContain('同人')
    expect(request).not.toHaveProperty('tools')
    expect(JSON.parse(request.messages[0]!.content[0]!.text)).toEqual({
      source: input.label, request: input.question, material: input.text, lastExchange: '',
    })
  })

  it.each([
    { question: '  ' }, { text: '文'.repeat(12001) }, { previous: 'x'.repeat(6001) },
    { label: 'x'.repeat(513) }, { question: 'x'.repeat(2001) }, { text: '\n'.repeat(12000) },
  ])('rejects invalid input before sending it', async patch => {
    const stream = vi.fn<Parameters<typeof consultStudio>[0]['stream']>()
    await expect(consultStudio({ stream }, selection, { ...input, ...patch })).rejects.toThrow()
    expect(stream).not.toHaveBeenCalled()
  })

  it.each([
    { events: [delta] }, { events: [stop] }, { events: [delta, stop, delta] },
    { events: [delta, { type: 'finish', reason: { kind: 'max-tokens' } }] },
    { events: [{ type: 'text-delta', text: 'x'.repeat(12001) }, stop] },
  ])('never offers incomplete or oversized file changes', async ({ events }) => {
    const model = { async *stream() { yield* events } }
    await expect(consultStudio(model, selection, { ...input, kind: 'change' })).rejects.toThrow()
  })
})
