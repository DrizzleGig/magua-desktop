/** Stable error codes for novel-domain callers. */
export type NovelErrorCode =
  | 'BOOK_NOT_FOUND'
  | 'CHAPTER_NOT_FOUND'
  | 'BRANCH_NOT_FOUND'
  | 'CANON_NOT_FOUND'
  | 'DRAFT_NOT_FOUND'
  | 'REVISION_CONFLICT'
  | 'DRAFT_NOT_PROPOSED'
  | 'INVALID_INPUT'

/** Base class for expected novel-domain failures. */
export class NovelError extends Error {
  /** Stable code callers branch on. */
  readonly code: NovelErrorCode

  /**
   * @param code - stable failure code.
   * @param message - actionable, user-facing message.
   */
  constructor(code: NovelErrorCode, message: string) {
    super(message)
    this.name = 'NovelError'
    this.code = code
  }
}

/** A write or draft application was based on a stale chapter revision. */
export class NovelConflictError extends NovelError {
  /** Revision the caller must re-read before retrying. */
  readonly currentRevision: number

  /**
   * @param message - actionable, user-facing message.
   * @param currentRevision - revision currently on disk.
   */
  constructor(message: string, currentRevision: number) {
    super('REVISION_CONFLICT', message)
    this.name = 'NovelConflictError'
    this.currentRevision = currentRevision
  }
}

/** A requested book, chapter, draft, or canon entry does not exist. */
export class NovelNotFoundError extends NovelError {
  /**
   * @param code - which entity kind was missing.
   * @param message - actionable, user-facing message.
   */
  constructor(code: Extract<NovelErrorCode, 'BOOK_NOT_FOUND' | 'CHAPTER_NOT_FOUND' | 'BRANCH_NOT_FOUND' | 'CANON_NOT_FOUND' | 'DRAFT_NOT_FOUND'>, message: string) {
    super(code, message)
    this.name = 'NovelNotFoundError'
  }
}
