/** A failed Remote call with the stable code and structured details from its failure result. */
export class RemoteCallError extends Error {
  /** Server-declared failure code. */
  readonly code: string
  /** Server-provided structured metadata, copied without adding local fields. */
  readonly details: Record<string, unknown>

  /**
   * @param code - server-declared failure code.
   * @param message - server-provided diagnostic, preserved verbatim.
   * @param details - server-provided structured metadata.
   */
  constructor(code: string, message: string, details: Readonly<Record<string, unknown>> = {}) {
    super(message)
    this.name = 'RemoteCallError'
    this.code = code
    this.details = { ...details }
  }
}
