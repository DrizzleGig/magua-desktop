import { describe, expect, it } from 'vitest'
import { authorizeCrossMode } from '../src/index.ts'

const WORKSPACES = ['ws-novel', 'ws-fanfic', 'ws-roleplay', 'ws-creative'] as const

describe('cross-mode access policy', () => {
  it('allows every operation inside the same workspace', () => {
    for (const operation of ['list', 'preview', 'copy', 'reference', 'write'] as const) {
      expect(authorizeCrossMode({
        viewerWorkspaceId: 'ws-novel',
        sourceWorkspaceId: 'ws-novel',
        operation,
        explicit: false,
      })).toEqual({ allowed: true })
    }
  })

  it('never lists another workspace by default', () => {
    for (const viewer of WORKSPACES) {
      for (const source of WORKSPACES) {
        if (viewer === source) continue
        const decision = authorizeCrossMode({
          viewerWorkspaceId: viewer,
          sourceWorkspaceId: source,
          operation: 'list',
          explicit: true,
        })
        expect(decision).toMatchObject({ allowed: false, code: 'CROSS_MODE_LIST_DENIED' })
      }
    }
  })

  it('requires an explicit read before a cross-workspace preview', () => {
    for (const viewer of WORKSPACES) {
      for (const source of WORKSPACES) {
        if (viewer === source) continue
        expect(authorizeCrossMode({
          viewerWorkspaceId: viewer,
          sourceWorkspaceId: source,
          operation: 'preview',
          explicit: false,
        })).toMatchObject({ allowed: false, code: 'CROSS_MODE_EXPLICIT_REQUIRED' })
        expect(authorizeCrossMode({
          viewerWorkspaceId: viewer,
          sourceWorkspaceId: source,
          operation: 'preview',
          explicit: true,
        })).toEqual({ allowed: true })
      }
    }
  })

  it('requires confirmation before copy or fixed reference', () => {
    for (const operation of ['copy', 'reference'] as const) {
      for (const viewer of WORKSPACES) {
        for (const source of WORKSPACES) {
          if (viewer === source) continue
          expect(authorizeCrossMode({
            viewerWorkspaceId: viewer,
            sourceWorkspaceId: source,
            operation,
            explicit: true,
          })).toMatchObject({ allowed: false, code: 'CROSS_MODE_CONFIRM_REQUIRED' })
          expect(authorizeCrossMode({
            viewerWorkspaceId: viewer,
            sourceWorkspaceId: source,
            operation,
            explicit: true,
            confirmed: true,
          })).toEqual({ allowed: true })
        }
      }
    }
  })

  it('never allows a cross-workspace write', () => {
    for (const viewer of WORKSPACES) {
      for (const source of WORKSPACES) {
        if (viewer === source) continue
        expect(authorizeCrossMode({
          viewerWorkspaceId: viewer,
          sourceWorkspaceId: source,
          operation: 'write',
          explicit: true,
          confirmed: true,
        })).toMatchObject({ allowed: false, code: 'CROSS_MODE_WRITE_DENIED' })
      }
    }
  })
})
