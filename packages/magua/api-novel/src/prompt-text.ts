/**
 * Whole-text guard for prompts that forward author prose to a model.
 * A request either carries the source complete or rejects it before any model
 * work; no caller may send a truncated prefix or suffix.
 */
import { NovelError } from '@magua/novel-core'

/**
 * Largest source text, measured after trimming leading and trailing
 * whitespace, that one prompt may carry whole. Shared by draft, revise,
 * material-analysis, and chapter-summary requests.
 */
export const PROMPT_SOURCE_TEXT_MAX_CHARS = 12_000

/** Request-specific wording used when a source text exceeds the prompt limit. */
export interface WholePromptTextContext {
  /** Author-facing name of the source, for example `样章` or `章节正文`. */
  readonly subject: string
  /** What stayed untouched and unreturned after the rejection. */
  readonly unchanged: string
  /** Author-facing retry suggestion for a shorter source. */
  readonly suggestion: string
}

/**
 * Return a source text unchanged when its trimmed length fits
 * {@link PROMPT_SOURCE_TEXT_MAX_CHARS}; otherwise reject it without echoing
 * any of its content. Surrounding whitespace is preserved in the returned
 * text. Callers validate blank input first with their own message.
 * @param text - complete source text about to become prompt content.
 * @param context - request-specific refusal wording.
 * @returns the original text, without slicing or trimming.
 * @throws NovelError with code `INVALID_INPUT` when the trimmed text exceeds
 * the whole-text limit; the message states the original and trimmed lengths
 * and the limit, says no model was called and the source and memory are
 * unchanged, and suggests splitting or manually shortening the text.
 */
export function requireWholePromptText(text: string, context: WholePromptTextContext): string {
  const trimmed = text.trim()
  if (trimmed.length <= PROMPT_SOURCE_TEXT_MAX_CHARS) return text
  const length = text.length === trimmed.length
    ? `原文本共 ${text.length} 字`
    : `原文本共 ${text.length} 字（去除首尾空白后 ${trimmed.length} 字）`
  throw new NovelError(
    'INVALID_INPUT',
    `${context.subject}${length}，超过可完整发送上限 ${PROMPT_SOURCE_TEXT_MAX_CHARS} 字。`
    + `为避免截断${context.subject}，本次未调用模型，${context.unchanged}。`
    + context.suggestion,
  )
}
