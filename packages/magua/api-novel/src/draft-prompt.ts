/**
 * Safe chapter-prose prompt construction for draft and revise generation.
 * Generation asks the model for a complete candidate, so a long chapter is
 * rejected instead of silently sending only its prefix.
 */
import { NovelError } from '@magua/novel-core'
import { PROMPT_SOURCE_TEXT_MAX_CHARS } from './prompt-text.ts'

/**
 * Largest chapter prose, measured after trimming leading and trailing
 * whitespace, that one draft or revise request may carry whole.
 */
export const DRAFT_CHAPTER_CONTENT_MAX_CHARS = PROMPT_SOURCE_TEXT_MAX_CHARS

/**
 * Build the user-message chapter prose for one draft or revise request.
 * A blank chapter keeps the old draft instruction. Existing prose is returned
 * unchanged, including its surrounding whitespace, only when the trimmed
 * prose fits the whole-content limit.
 * @param content - current chapter prose.
 * @returns the complete current prose, or the empty-chapter instruction.
 * @throws NovelError with code `INVALID_INPUT` when the trimmed prose exceeds
 * {@link DRAFT_CHAPTER_CONTENT_MAX_CHARS}; the message states the length,
 * that no model was called, no candidate was generated, the original chapter
 * is unchanged, and suggests splitting or editing it manually first.
 */
export function buildDraftChapterPrompt(content: string): string {
  const trimmed = content.trim()
  if (trimmed === '') return '请起草本章。'
  if (trimmed.length > DRAFT_CHAPTER_CONTENT_MAX_CHARS) {
    throw new NovelError(
      'INVALID_INPUT',
      `章节正文去除首尾空白后共 ${trimmed.length} 字，超过可完整发送上限 ${DRAFT_CHAPTER_CONTENT_MAX_CHARS} 字。`
      + '为避免截断正文，本次未调用模型、未生成候选稿，原稿保持不变。'
      + '请先分段处理、手动编辑正文或改用其他后续方式后再重试。',
    )
  }
  return content
}
