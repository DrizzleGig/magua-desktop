/** Live viewers must not initiate model calls with the owner's credentials. */
import { expect, it } from 'vitest'
import { VIEWER_ENDPOINT_CLASSES } from '../src/endpoint-classification.ts'

it('reserves novel workbench consultations for the owner', () => {
  expect(VIEWER_ENDPOINT_CLASSES['novel/consult']).toBe('owner-only')
})

it('keeps book recall, editor tools and cancellation with the author', () => {
  for (const endpoint of ['novel/previewScene', 'novel/developScene', 'novel/cancelScene'] as const) {
    expect(VIEWER_ENDPOINT_CLASSES[endpoint]).toBe('owner-only')
  }
})

it('keeps workspace team records, approvals and controls with their owner', () => {
  for (const endpoint of ['novel/readTeam', 'novel/editTeam', 'novel/runTeam', 'novel/cancelTeam'] as const) {
    expect(VIEWER_ENDPOINT_CLASSES[endpoint]).toBe('owner-only')
  }
})
