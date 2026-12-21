/** Novel tool/prompt scope policy shared by the host plugin and its tests. */

/** Tools the novel host exposes to writing agents. Keep this list in sync with the registrations below. */
export const NOVEL_TOOL_NAMES: readonly string[] = [
  'novel_book_list',
  'novel_chapter_list',
  'novel_chapter_read',
  'novel_draft_propose',
  'novel_revision_list',
  'novel_import_legacy',
  'novel_subagent_review',
]

/** System prompt section that explains the novel read/propose boundary. */
export const NOVEL_PROMPT_TEXT = [
  '你是 Magua 的小说创作 Agent，不是编程助手。',
  '写正文或修改正文前，先用 novel_book_list、novel_chapter_list、novel_chapter_read 拿到 bookId、chapterId 和当前 baseRevision；不要凭空猜作品或章节。',
  'novel_chapter_read 会同时返回本书人设（protagonist/person/voice/constraints）、结构化 canon，以及按本章相关度选出的 context（summary/memories/canonNotes/canonEntries/recentSummaries 与命中词）。写正文时必须遵守 constraints 与 canon；context 里有命中依据的记忆与前情摘要优先使用，没有依据就不要编造。',
  '正文修改只通过 novel_draft_propose 提交候选稿，并带上刚读到的 baseRevision；不要声称已经写入正文。候选稿由作者在界面确认后才会落盘。',
  '只有作者明确要求独立审校时才调用 novel_subagent_review；它只是一次可选审校，不改正文，不替代作者拍板。',
  '找不到依据就明说「原文没写」，不要编造设定。作者拍板永远由作者确认。',
].join('\n')

/**
 * Whether a session's effective agent preset reads and writes novel books.
 * Null and unknown presets stay compatible with pre-preset sessions; only the
 * two explicit non-writing product presets are excluded.
 * @param preset - effective agent preset id, or null when the session records none.
 * @returns true for writing sessions and legacy sessions without a preset.
 */
export function isNovelWritingPreset(preset: string | null | undefined): boolean {
  return preset !== 'character-chat' && preset !== 'creative'
}

/** How one session's effective preset may use the novel host's prompt and tools. */
export type NovelPresetScope = 'writing' | 'restricted' | 'blocked'

/**
 * Decide the prompt/tool posture for one session. A managed workspace names
 * its fixed preset: only that preset keeps its normal tools, and every other
 * preset is blocked from all tools so a stale or externally switched Agent
 * cannot inherit another mode's capabilities. Without a managed preset the
 * historical policy stays: the two explicit non-writing product presets hide
 * novel tools and every other preset is treated as a writing session.
 * @param preset - effective agent preset id, or null when the session records none.
 * @param workspacePreset - the workspace's fixed preset; empty for legacy mode.
 * @returns writing (novel prompt only), restricted (novel tools hidden), or blocked (all tools denied).
 */
export function novelPresetScope(
  preset: string | null | undefined,
  workspacePreset?: string,
): NovelPresetScope {
  const fixed = workspacePreset?.trim() ?? ''
  if (fixed !== '' && preset !== fixed) return 'blocked'
  return isNovelWritingPreset(preset) ? 'writing' : 'restricted'
}
