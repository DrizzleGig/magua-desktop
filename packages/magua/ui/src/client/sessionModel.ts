/** Model-selection projection read from the root-scope Session list for main-panel pages. */
import type { ModelSelection } from '@magua/api-novel/types'

/** Minimal Session-list view needed to find the main-view Session's recorded model route. */
export interface MainSessionListView {
  readonly byId: Readonly<Record<string, { readonly id: string; readonly retainedBy: { readonly mainView?: number } }>>
  readonly projectionsBySession: Readonly<Record<string, {
    readonly values: {
      readonly modelSelection?: {
        readonly next: { readonly provider: string; readonly model: string; readonly reasoningEffort?: string } | null
      } | null
    }
  }>>
}

/**
 * Read the next-step model selection projected for the Session retained by the main view.
 * Main-panel pages are root-scoped, so the Session-scoped `useProjection` seat is not part
 * of their runtime props; the root `useSessions` snapshot exposes the same projection
 * values per Session.
 * @param state - Session-list snapshot delivered through `useSessions`.
 * @returns the current Session's recorded model route, or undefined before one exists.
 */
export function mainSessionModelSelection(state: MainSessionListView): ModelSelection | undefined {
  const current = Object.values(state.byId).find(session => (session.retainedBy.mainView ?? 0) > 0)
  if (current === undefined) return undefined
  return state.projectionsBySession[current.id]?.values.modelSelection?.next ?? undefined
}
