/** Validate the optional JSON finding block returned by a review subagent. */

/** One actionable review finding. */
export interface ReviewIssue {
  readonly problem: string
  readonly evidence: string
  readonly suggestion: string
}

/** Structured review result accepted from a subagent. */
export interface ReviewFindings {
  readonly summary: string
  readonly issues: readonly ReviewIssue[]
}

const MAX_ISSUES = 8
const MAX_TEXT = 1000

function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

function text(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed === '' || trimmed.length > MAX_TEXT) return undefined
  return trimmed
}

/**
 * Extract one JSON object from a reviewer reply and validate its fields.
 * The reviewer may surround the object with prose or a Markdown fence.
 * @param reply - raw subagent text.
 * @returns validated findings, or undefined when no valid object is present.
 */
export function parseReviewFindings(reply: string): ReviewFindings | undefined {
  const start = reply.indexOf('{')
  const end = reply.lastIndexOf('}')
  if (start < 0 || end <= start) return undefined
  let value: unknown
  try {
    value = JSON.parse(reply.slice(start, end + 1))
  } catch {
    return undefined
  }
  const root = record(value)
  if (root === undefined) return undefined
  const summary = text(root.summary)
  if (summary === undefined || !Array.isArray(root.issues)) return undefined
  if (root.issues.length > MAX_ISSUES) return undefined
  const issues: ReviewIssue[] = []
  for (const item of root.issues) {
    const entry = record(item)
    if (entry === undefined) return undefined
    const problem = text(entry.problem)
    const evidence = text(entry.evidence)
    const suggestion = text(entry.suggestion)
    if (problem === undefined || evidence === undefined || suggestion === undefined) return undefined
    issues.push({ problem, evidence, suggestion })
  }
  return { summary, issues }
}
