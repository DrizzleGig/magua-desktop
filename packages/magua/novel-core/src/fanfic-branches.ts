/**
 * Fanfic branch work copies: persisted shape validation and branch naming
 * rules. `NovelLibrary` owns the file operations; this module is React-free
 * and performs no I/O.
 */
import { NovelError } from './errors.ts'
import type {
  Chapter, FanficBranch, FanficBranchFile, FanficBranchForkAnchor, FanficBranchRevision,
} from './types.ts'

/** Longest accepted fanfic branch display name, in UTF-16 code units. */
export const MAX_FANFIC_BRANCH_NAME = 120

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

/**
 * Normalize and validate a fanfic branch display name.
 * Names are trimmed, limited, control-character free, and may not be `main`
 * (case-insensitive), which is reserved for the manuscript.
 * @param value - proposed display name.
 * @returns the trimmed name.
 * @throws NovelError INVALID_INPUT for an empty, too long, reserved, or control-character name.
 */
export function fanficBranchName(value: string): string {
  if (typeof value !== 'string') throw new NovelError('INVALID_INPUT', '分支名称必须是字符串')
  const name = value.trim()
  if (name === '') throw new NovelError('INVALID_INPUT', '分支名称不能为空')
  if (name.length > MAX_FANFIC_BRANCH_NAME) {
    throw new NovelError('INVALID_INPUT', `分支名称不能超过 ${MAX_FANFIC_BRANCH_NAME} 个字符`)
  }
  if (/[\u0000-\u001f\u007f]/u.test(name)) throw new NovelError('INVALID_INPUT', '分支名称不能包含控制字符')
  if (name.toLocaleLowerCase() === 'main') throw new NovelError('INVALID_INPUT', 'main 是主稿的保留名称，不能用作分支名称')
  return name
}

/**
 * Validate one stored fork anchor.
 * @param value - parsed JSON value.
 * @returns whether the value is a fork anchor.
 */
export function isFanficBranchForkAnchor(value: unknown): value is FanficBranchForkAnchor {
  return isRecord(value)
    && typeof value.chapterId === 'string' && value.chapterId.trim() !== ''
    && isNonNegativeInteger(value.offset)
}

function isBranchChapter(value: unknown): value is Chapter {
  return isRecord(value)
    && typeof value.id === 'string' && value.id.trim() !== ''
    && typeof value.bookId === 'string'
    && typeof value.title === 'string'
    && isNonNegativeInteger(value.order)
    && typeof value.revision === 'number' && Number.isInteger(value.revision) && value.revision >= 1
    && isNonNegativeInteger(value.wordCount)
    && typeof value.createdAt === 'string'
    && typeof value.updatedAt === 'string'
    && typeof value.content === 'string'
    && (value.volume === undefined || typeof value.volume === 'string')
}

/**
 * Validate one stored fanfic branch record.
 * @param value - parsed JSON value.
 * @returns whether the value is a branch record.
 */
export function isFanficBranch(value: unknown): value is FanficBranch {
  return isRecord(value)
    && value.schemaVersion === 1
    && typeof value.id === 'string' && value.id.trim() !== ''
    && typeof value.bookId === 'string' && value.bookId.trim() !== ''
    && typeof value.name === 'string' && value.name.trim() !== ''
    && (value.parentBranchId === null || (typeof value.parentBranchId === 'string' && value.parentBranchId.trim() !== ''))
    && (value.originSnapshotId === null || (typeof value.originSnapshotId === 'string' && value.originSnapshotId !== ''))
    && isNonNegativeInteger(value.baseRevision)
    && (value.forkAnchor === null || isFanficBranchForkAnchor(value.forkAnchor))
    && typeof value.createdAt === 'string'
    && typeof value.updatedAt === 'string'
    && isNonNegativeInteger(value.draftRevision)
    && isNonNegativeInteger(value.chapterCount)
    && isNonNegativeInteger(value.wordCount)
}

/**
 * Validate one stored branch file: branch metadata plus its independent chapter copies.
 * The chapter count and word count must agree with the copies, and every chapter must belong to the branch book.
 * @param value - parsed JSON value.
 * @returns whether the value is a fanfic branch file.
 */
export function isFanficBranchFile(value: unknown): value is FanficBranchFile {
  if (!isRecord(value) || value.schemaVersion !== 1 || !isFanficBranch(value.branch) || !Array.isArray(value.chapters)) {
    return false
  }
  if (value.revisions !== undefined) {
    if (!Array.isArray(value.revisions) || !value.revisions.every(isFanficBranchRevision)) return false
  }
  if (value.chapters.length !== value.branch.chapterCount) return false
  const ids = new Set<string>()
  let wordCount = 0
  for (const chapter of value.chapters) {
    if (!isBranchChapter(chapter) || chapter.bookId !== value.branch.bookId) return false
    if (ids.has(chapter.id)) return false
    ids.add(chapter.id)
    wordCount += chapter.wordCount
  }
  return wordCount === value.branch.wordCount
}

/**
 * Validate one stored branch chapter revision.
 * @param value - parsed JSON value.
 * @returns whether the value is a branch revision record.
 */
export function isFanficBranchRevision(value: unknown): value is FanficBranchRevision {
  return isRecord(value)
    && typeof value.chapterId === 'string' && value.chapterId.trim() !== ''
    && typeof value.revision === 'number' && Number.isInteger(value.revision) && value.revision >= 1
    && typeof value.content === 'string'
    && isNonNegativeInteger(value.wordCount)
    && typeof value.at === 'string'
    && (value.source === 'fork' || value.source === 'author' || value.source === 'restore')
}
