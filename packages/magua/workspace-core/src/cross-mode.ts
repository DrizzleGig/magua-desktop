/** Pure cross-mode access policy: default hidden, explicit read, confirmed copy. */
import type { CrossModeDecision, CrossModeRequest } from './types.ts'

/**
 * Decide whether one cross-mode operation is allowed.
 *
 * Same-workspace access is always allowed. Across workspaces:
 * listing is never allowed; preview needs an explicit reader; copy and fixed
 * reference need the explicit reader plus confirmation; writes are denied.
 * @param request - viewer, source, operation and author actions.
 * @returns an allowed result or a coded denial.
 */
export function authorizeCrossMode(request: CrossModeRequest): CrossModeDecision {
  if (request.viewerWorkspaceId === request.sourceWorkspaceId) return { allowed: true }
  switch (request.operation) {
    case 'list':
      return {
        allowed: false,
        code: 'CROSS_MODE_LIST_DENIED',
        reason: 'a workspace list never includes objects owned by another workspace',
      }
    case 'write':
      return {
        allowed: false,
        code: 'CROSS_MODE_WRITE_DENIED',
        reason: 'cross-workspace writes are never allowed; copy creates a new object instead',
      }
    case 'preview':
      return request.explicit
        ? { allowed: true }
        : {
          allowed: false,
          code: 'CROSS_MODE_EXPLICIT_REQUIRED',
          reason: 'the author must open the explicit cross-mode reader for this object',
        }
    case 'copy':
    case 'reference':
      if (!request.explicit) {
        return {
          allowed: false,
          code: 'CROSS_MODE_EXPLICIT_REQUIRED',
          reason: 'the author must open the explicit cross-mode reader for this object',
        }
      }
      return request.confirmed === true
        ? { allowed: true }
        : {
          allowed: false,
          code: 'CROSS_MODE_CONFIRM_REQUIRED',
          reason: 'the author must confirm the copy or fixed reference',
        }
  }
}
