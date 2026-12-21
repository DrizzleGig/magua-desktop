/**
 * Branch-scoped author exceptions to deterministic canon findings.
 *
 * These functions are pure: they never write files, touch canon entries or
 * chapters, or mutate caller arrays and objects. Matching uses the exact
 * branch, entry identity, and finding fingerprint. An exception for one
 * branch never applies to another branch, and changed evidence, message,
 * entry identity, chapter id, or a pinned stale chapter revision leaves the
 * reminder unexempted. Current CanonIssue records carry no chapter revision;
 * callers must pin and supply that revision explicitly when they need it.
 */
import { NovelError } from './errors.ts'
import type {
  CanonCheckResult, CanonException, CanonExceptionDecision, CanonExceptionFilterOptions,
  CanonExceptionFilterResult, CanonExceptionMatch, CanonIssue, RecordCanonExceptionInput,
  RecordCanonExceptionResult,
} from './types.ts'

const SHA256_INITIAL = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
])

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

function rotateRight(value: number, bits: number): number {
  return ((value >>> bits) | (value << (32 - bits))) >>> 0
}

/** Pure synchronous SHA-256 over UTF-8 text, used for portable evidence fingerprints. */
function sha256Hex(value: string): string {
  const bytes = new TextEncoder().encode(value)
  const bitLength = bytes.length * 8
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64
  const data = new Uint8Array(paddedLength)
  data.set(bytes)
  data[bytes.length] = 0x80
  const view = new DataView(data.buffer)
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x1_0000_0000), false)
  view.setUint32(paddedLength - 4, bitLength >>> 0, false)

  const state = new Uint32Array(SHA256_INITIAL)
  const words = new Uint32Array(64)
  for (let offset = 0; offset < data.length; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      words[index] = view.getUint32(offset + index * 4, false)
    }
    for (let index = 16; index < 64; index += 1) {
      const word15 = words[index - 15] ?? 0
      const word2 = words[index - 2] ?? 0
      const sigma0 = (rotateRight(word15, 7) ^ rotateRight(word15, 18) ^ (word15 >>> 3)) >>> 0
      const sigma1 = (rotateRight(word2, 17) ^ rotateRight(word2, 19) ^ (word2 >>> 10)) >>> 0
      words[index] = ((words[index - 16] ?? 0) + sigma0 + (words[index - 7] ?? 0) + sigma1) >>> 0
    }

    let a = state[0] ?? 0
    let b = state[1] ?? 0
    let c = state[2] ?? 0
    let d = state[3] ?? 0
    let e = state[4] ?? 0
    let f = state[5] ?? 0
    let g = state[6] ?? 0
    let h = state[7] ?? 0
    for (let index = 0; index < 64; index += 1) {
      const sum1 = (rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25)) >>> 0
      const choose = ((e & f) ^ (~e & g)) >>> 0
      const temp1 = (h + sum1 + choose + (SHA256_K[index] ?? 0) + (words[index] ?? 0)) >>> 0
      const sum0 = (rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22)) >>> 0
      const majority = ((a & b) ^ (a & c) ^ (b & c)) >>> 0
      const temp2 = (sum0 + majority) >>> 0
      h = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }
    state[0] = ((state[0] ?? 0) + a) >>> 0
    state[1] = ((state[1] ?? 0) + b) >>> 0
    state[2] = ((state[2] ?? 0) + c) >>> 0
    state[3] = ((state[3] ?? 0) + d) >>> 0
    state[4] = ((state[4] ?? 0) + e) >>> 0
    state[5] = ((state[5] ?? 0) + f) >>> 0
    state[6] = ((state[6] ?? 0) + g) >>> 0
    state[7] = ((state[7] ?? 0) + h) >>> 0
  }
  return [...state].map(word => word.toString(16).padStart(8, '0')).join('')
}

/** Finding fields frozen into an exception; absent identifiers stay distinct from empty ones. */
interface CanonFindingIdentity {
  readonly entryId?: string
  readonly entryName?: string
  readonly chapterId: string | null
  readonly evidenceHash: string | null
  readonly issueFingerprint: string
}

function present(value: string | undefined): string | undefined {
  return value !== undefined && value.trim() !== '' ? value : undefined
}

function identityOf(issue: CanonIssue): CanonFindingIdentity {
  const entryId = present(issue.entryId)
  const entryName = present(issue.entryName)
  const chapterId = present(issue.chapterId) ?? null
  const evidenceHash = issue.evidence === undefined ? null : sha256Hex(issue.evidence)
  const issueFingerprint = sha256Hex(JSON.stringify([
    'magua.canon-issue.v1',
    issue.kind,
    issue.severity,
    entryId ?? null,
    entryName ?? null,
    chapterId,
    issue.message,
    evidenceHash,
  ]))
  return { ...(entryId === undefined ? {} : { entryId }), ...(entryName === undefined ? {} : { entryName }), chapterId, evidenceHash, issueFingerprint }
}

/**
 * Compute the stable SHA-256 fingerprint of one canon finding.
 * The fingerprint covers kind, severity, entry identity, chapter id, message,
 * and exact evidence, so it changes whenever the underlying finding changes.
 * @param issue - finding to fingerprint.
 * @returns lowercase hexadecimal SHA-256 digest.
 */
export function canonIssueFingerprint(issue: CanonIssue): string {
  return identityOf(issue).issueFingerprint
}

function exceptionId(branchId: string, issueFingerprint: string): string {
  return `canon-exception.v1:${sha256Hex(`magua.canon-exception.v1\u0000${branchId}\u0000${issueFingerprint}`)}`
}

function timestampOf(value: string): string {
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) {
    throw new NovelError('INVALID_INPUT', 'Canon exception timestamp must be an ISO-compatible date')
  }
  return new Date(parsed).toISOString()
}

function validateDecision(decision: CanonExceptionDecision): void {
  if (decision !== 'allow' && decision !== 'deviation') {
    throw new NovelError('INVALID_INPUT', `Unknown canon exception decision: ${String(decision)}`)
  }
}

/**
 * Record or replace the single exception for one branch and one canon finding.
 * Re-recording the same branch and finding updates its decision, reason, or
 * pinned chapter revision, preserves the lineage id and creation time, and
 * increases the record revision. The previous input list remains intact.
 * @param exceptions - existing exception records; not mutated.
 * @param input - finding, branch, decision, non-empty reason, timestamp, and optional reviewed chapter revision.
 * @returns the written record and a new array containing other records plus that record once.
 */
export function recordCanonException(
  exceptions: readonly CanonException[],
  input: RecordCanonExceptionInput,
): RecordCanonExceptionResult {
  if (input.branchId.trim() === '') {
    throw new NovelError('INVALID_INPUT', 'Canon exception requires a non-empty branch id')
  }
  validateDecision(input.decision)
  const reason = input.reason.trim()
  if (reason === '') {
    throw new NovelError('INVALID_INPUT', 'Canon exception requires an author reason')
  }
  const identity = identityOf(input.issue)
  if (identity.entryId === undefined && identity.entryName === undefined) {
    throw new NovelError('INVALID_INPUT', 'Canon exception requires an entry id or entry name')
  }
  if (input.chapterRevision !== undefined) {
    if (!Number.isInteger(input.chapterRevision) || input.chapterRevision < 1) {
      throw new NovelError('INVALID_INPUT', 'Canon exception chapter revision must be a positive integer')
    }
    if (identity.chapterId === null) {
      throw new NovelError('INVALID_INPUT', 'Canon exception chapter revision requires a chapter id on the finding')
    }
  }
  const timestamp = timestampOf(input.at)
  const id = exceptionId(input.branchId, identity.issueFingerprint)
  const isExisting = (item: CanonException): boolean => (
    item.id === id || (item.branchId === input.branchId && item.issueFingerprint === identity.issueFingerprint)
  )
  const existing = exceptions.filter(isExisting)
  let revision = 0
  let createdAt: string | undefined
  for (const item of existing) {
    if (item.revision > revision) revision = item.revision
    if (createdAt === undefined || item.createdAt < createdAt) createdAt = item.createdAt
  }
  const exception: CanonException = {
    id,
    branchId: input.branchId,
    ...(identity.entryId === undefined ? {} : { entryId: identity.entryId }),
    ...(identity.entryName === undefined ? {} : { entryName: identity.entryName }),
    issueKind: input.issue.kind,
    chapterId: identity.chapterId,
    evidenceHash: identity.evidenceHash,
    issueFingerprint: identity.issueFingerprint,
    ...(input.chapterRevision === undefined ? {} : { chapterRevision: input.chapterRevision }),
    decision: input.decision,
    reason,
    createdAt: createdAt ?? timestamp,
    updatedAt: timestamp,
    revision: revision + 1,
  }
  return { exceptions: [...exceptions.filter(item => !isExisting(item)), exception], exception }
}

/**
 * Revoke one exception record by id without changing the previous list.
 * Other records, including the same finding on another branch, remain.
 * @param exceptions - existing exception records; not mutated.
 * @param id - id of the exception to remove.
 * @returns a new list without records carrying that id.
 */
export function revokeCanonException(exceptions: readonly CanonException[], id: string): CanonException[] {
  return exceptions.filter(exception => exception.id !== id)
}

function currentChapterRevision(
  chapterId: string,
  options: CanonExceptionFilterOptions,
): number | undefined {
  const revisions = options.chapterRevisions
  if (revisions === undefined || !Object.prototype.hasOwnProperty.call(revisions, chapterId)) return undefined
  const value = revisions[chapterId]
  return Number.isInteger(value) && value !== undefined && value >= 1 ? value : undefined
}

function isCheckResult(input: readonly CanonIssue[] | CanonCheckResult): input is CanonCheckResult {
  return !Array.isArray(input)
}

function matchesFinding(
  exception: CanonException,
  issue: CanonIssue,
  identity: CanonFindingIdentity,
  options: CanonExceptionFilterOptions,
): boolean {
  if (exception.issueFingerprint !== identity.issueFingerprint) return false
  if (exception.entryId !== identity.entryId || exception.entryName !== identity.entryName) return false
  if (exception.issueKind !== issue.kind || exception.chapterId !== identity.chapterId) return false
  if (exception.evidenceHash !== identity.evidenceHash) return false
  if (exception.chapterRevision === undefined) return true
  if (!Number.isInteger(exception.chapterRevision) || exception.chapterRevision < 1) return false
  if (identity.chapterId === null) return false
  return currentChapterRevision(identity.chapterId, options) === exception.chapterRevision
}

/**
 * Separate canon findings into unexempted reminders and branch-authorized exceptions.
 * An exception must share the exact branch, entry identity, and finding
 * fingerprint; it cannot exempt another entry, evidence, chapter, or branch.
 * Pinned chapter revisions require a matching current revision in options;
 * unpinned records cannot detect revision-only prose changes. Records for a
 * requested branch that no longer match are returned in `unmatched`, never
 * deleted. Records from other branches are ignored for this evaluation.
 * @param input - findings from one canon check result, or the check result itself.
 * @param exceptions - branch exception records; not mutated.
 * @param branchId - branch whose findings are being evaluated.
 * @param options - optional current chapter revisions for pinned records.
 * @returns unexempted findings, matched pairs, and applied or unmatched branch records.
 */
export function filterCanonIssues(
  input: readonly CanonIssue[] | CanonCheckResult,
  exceptions: readonly CanonException[],
  branchId: string,
  options: CanonExceptionFilterOptions = {},
): CanonExceptionFilterResult {
  const issues: readonly CanonIssue[] = isCheckResult(input) ? input.issues : input
  if (branchId.trim() === '') return { unexempted: [...issues], exempted: [], applied: [], unmatched: [] }

  const chosen = new Map<string, CanonException>()
  for (const exception of exceptions) {
    if (exception.branchId !== branchId) continue
    const previous = chosen.get(exception.issueFingerprint)
    if (previous === undefined || exception.revision >= previous.revision) {
      chosen.set(exception.issueFingerprint, exception)
    }
  }

  const unexempted: CanonIssue[] = []
  const exempted: CanonExceptionMatch[] = []
  const appliedRecords = new Set<CanonException>()
  for (const issue of issues) {
    const identity = identityOf(issue)
    const exception = chosen.get(identity.issueFingerprint)
    if (exception !== undefined && matchesFinding(exception, issue, identity, options)) {
      exempted.push({ issue, exception })
      appliedRecords.add(exception)
    } else {
      unexempted.push(issue)
    }
  }
  const applied: CanonException[] = []
  const unmatched: CanonException[] = []
  for (const exception of chosen.values()) {
    if (appliedRecords.has(exception)) applied.push(exception)
    else unmatched.push(exception)
  }
  return { unexempted, exempted, applied, unmatched }
}

/** One canon entry's backup id and the id assigned by restore. */
export interface RestoredCanonEntryMap {
  /** Canon entry id recorded in the backup. */
  sourceId: string
  /** Id of the restored canon entry. */
  id: string
}

/** One chapter's backup identity and the id and revision assigned by restore. */
export interface RestoredCanonChapterMap {
  /** Chapter id recorded in the backup; absent ids are passed through as empty strings. */
  sourceId: string
  /** Id of the restored chapter. */
  id: string
  /** Chapter revision the backup captured; absent in backups created before this field existed. */
  sourceRevision?: number
  /** Current revision of the restored chapter; absent when it was not read back. */
  currentRevision?: number
}

/** Input for translating backup canon exceptions to restored finding identities. */
export interface RemapRestoredCanonExceptionsInput {
  /** Exception records read from one backup book; not mutated. */
  exceptions: readonly CanonException[]
  /** Findings produced by checking the restored book and its chapters; not mutated. */
  issues: readonly CanonIssue[]
  /** Every backed-up canon entry paired with its restored entry id. */
  canon: readonly RestoredCanonEntryMap[]
  /** Every restored chapter paired with its backed-up chapter id and revisions. */
  chapters: readonly RestoredCanonChapterMap[]
}

/**
 * Map backup exceptions onto restored findings by reversing the restore id reassignment.
 * Each new finding is translated back to the backup's canon and chapter ids and
 * fingerprinted with the same rules as {@link filterCanonIssues}. A record is
 * rebuilt only when exactly one translated finding matches its fingerprint and
 * frozen fields. A pinned record is rebuilt only when the backed-up chapter
 * revision equals its pin and the restored chapter has a current revision; the
 * pin moves to that current revision. Records without a unique match, and
 * records whose ids or revisions cannot be confirmed from the backup, are
 * returned unchanged. Rebuilt records keep the branch, decision, reason,
 * timestamps, and record revision, and receive the new finding-derived id and
 * fingerprint. When rebuilt records collapse onto one id, the highest record
 * revision wins and a tie keeps the later input record.
 * @param input - backup exceptions, restored findings, and restored id pairs.
 * @returns a new list in backup order with matched records translated.
 */
export function remapRestoredCanonExceptions(input: RemapRestoredCanonExceptionsInput): CanonException[] {
  if (input.exceptions.length === 0) return []
  const canonOldToNew = uniqueRestoreMapping(input.canon)
  const canonNewToOld = reverseRestoreMapping(canonOldToNew)
  const chapterOldToNew = uniqueRestoreMapping(input.chapters)
  const chapterNewToOld = reverseRestoreMapping(chapterOldToNew)
  const chaptersBySourceId = new Map<string, RestoredCanonChapterMap>()
  for (const chapter of input.chapters) {
    if (chapterOldToNew.get(chapter.sourceId) === chapter.id) chaptersBySourceId.set(chapter.sourceId, chapter)
  }

  interface FindingCandidate {
    readonly issue: CanonIssue
    readonly identity: CanonFindingIdentity
  }
  const candidates = new Map<string, Map<string, FindingCandidate>>()
  for (const issue of input.issues) {
    const newIdentity = identityOf(issue)
    const newEntryId = present(issue.entryId)
    const newChapterId = present(issue.chapterId)
    if (newEntryId !== undefined && !canonNewToOld.has(newEntryId)) continue
    if (newChapterId !== undefined && !chapterNewToOld.has(newChapterId)) continue
    const oldEntryId = newEntryId === undefined ? undefined : canonNewToOld.get(newEntryId)
    const oldChapterId = newChapterId === undefined ? undefined : chapterNewToOld.get(newChapterId)
    if (newEntryId !== undefined && oldEntryId === undefined) continue
    if (newChapterId !== undefined && oldChapterId === undefined) continue
    const translated: CanonIssue = { ...issue }
    if (oldEntryId !== undefined) translated.entryId = oldEntryId
    if (oldChapterId !== undefined) translated.chapterId = oldChapterId
    const oldIdentity = identityOf(translated)
    const group = candidates.get(oldIdentity.issueFingerprint) ?? new Map<string, FindingCandidate>()
    group.set(newIdentity.issueFingerprint, { issue, identity: oldIdentity })
    candidates.set(oldIdentity.issueFingerprint, group)
  }

  const chosen = new Map<string, CanonException>()
  const order: string[] = []
  for (const exception of input.exceptions) {
    let next = exception
    const group = candidates.get(exception.issueFingerprint)
    if (group !== undefined && group.size === 1) {
      const candidate = [...group.values()][0]
      const identity = candidate?.identity
      if (candidate !== undefined && identity !== undefined
        && exception.entryId === identity.entryId
        && exception.entryName === identity.entryName
        && exception.issueKind === candidate.issue.kind
        && exception.chapterId === identity.chapterId
        && exception.evidenceHash === identity.evidenceHash
        && exception.branchId.trim() !== ''
        && exception.reason.trim() !== ''
        && Number.isFinite(Date.parse(exception.updatedAt))) {
        let chapterRevision: number | undefined
        let confirmed = true
        if (exception.chapterRevision !== undefined) {
          const chapter = identity.chapterId === null ? undefined : chaptersBySourceId.get(identity.chapterId)
          if (chapter === undefined
            || chapter.sourceRevision === undefined
            || chapter.sourceRevision !== exception.chapterRevision
            || chapter.currentRevision === undefined
            || !Number.isInteger(chapter.currentRevision)
            || chapter.currentRevision < 1) {
            confirmed = false
          } else {
            chapterRevision = chapter.currentRevision
          }
        }
        if (confirmed) {
          const recorded = recordCanonException([], {
            issue: candidate.issue,
            branchId: exception.branchId,
            decision: exception.decision,
            reason: exception.reason,
            at: exception.updatedAt,
            ...(chapterRevision === undefined ? {} : { chapterRevision }),
          }).exception
          next = {
            ...recorded,
            createdAt: exception.createdAt,
            updatedAt: exception.updatedAt,
            revision: exception.revision,
          }
        }
      }
    }
    const previous = chosen.get(next.id)
    if (previous !== undefined && previous.revision > next.revision) continue
    if (previous === undefined) order.push(next.id)
    chosen.set(next.id, next)
  }
  return order
    .map(id => chosen.get(id))
    .filter((exception): exception is CanonException => exception !== undefined)
}

/** Pair old and new ids only when each side occurs once and both are non-empty. */
function uniqueRestoreMapping(items: readonly { sourceId: string; id: string }[]): Map<string, string> {
  const sourceCounts = new Map<string, number>()
  const targetCounts = new Map<string, number>()
  for (const item of items) {
    sourceCounts.set(item.sourceId, (sourceCounts.get(item.sourceId) ?? 0) + 1)
    targetCounts.set(item.id, (targetCounts.get(item.id) ?? 0) + 1)
  }
  const mapping = new Map<string, string>()
  for (const item of items) {
    if (item.sourceId.trim() === '' || item.id.trim() === '') continue
    if (sourceCounts.get(item.sourceId) !== 1 || targetCounts.get(item.id) !== 1) continue
    mapping.set(item.sourceId, item.id)
  }
  return mapping
}

function reverseRestoreMapping(mapping: ReadonlyMap<string, string>): Map<string, string> {
  return new Map([...mapping].map(([sourceId, id]) => [id, sourceId]))
}
