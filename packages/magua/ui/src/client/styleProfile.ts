/** Deterministic style statistics for one imported sample. */

/** Measurements extracted from a voice sample. */
export interface StyleProfile {
  /** Non-whitespace characters. */
  chars: number
  /** Sentences split on terminal punctuation. */
  sentences: number
  /** Mean characters per sentence. */
  averageSentence: number
  /** Non-empty paragraph lines. */
  paragraphs: number
  /** Quoted characters as a share of all characters, 0–1. */
  dialogueRatio: number
  comma: number
  period: number
  question: number
  exclamation: number
  ellipsis: number
  /** Human-readable Chinese summary stored as the voice material body. */
  summary: string
}

const QUOTE = /“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/g

/**
 * Measure a sample of prose.
 * @param input - author-provided sample text.
 * @returns style measurements and a summary.
 */
export function analyzeStyle(input: string): StyleProfile {
  const text = input.trim()
  const chars = [...text.replace(/\s/g, '')].length
  const paragraphs = text.split(/\r?\n/).filter(line => line.trim() !== '').length
  const sentences = text.split(/[。！？!?…]+/).filter(part => part.trim() !== '').length
  const averageSentence = sentences === 0 ? 0 : Math.round((chars / sentences) * 10) / 10
  const quoted = (text.match(QUOTE) ?? []).join('').replace(/\s/g, '').length
  const dialogueRatio = chars === 0 ? 0 : Math.round((quoted / chars) * 1000) / 1000
  const comma = (text.match(/，|,/g) ?? []).length
  const period = (text.match(/。|\./g) ?? []).length
  const question = (text.match(/？|\?/g) ?? []).length
  const exclamation = (text.match(/！|!/g) ?? []).length
  const ellipsis = (text.match(/……|…/g) ?? []).length
  const summary = [
    `样章统计：约 ${chars} 字，${sentences} 句，平均句长 ${averageSentence} 字，对话占比 ${Math.round(dialogueRatio * 100)}%，${paragraphs} 段。`,
    `标点：逗号 ${comma}，句号 ${period}，问号 ${question}，叹号 ${exclamation}，省略号 ${ellipsis}。`,
  ].join('\n')
  return { chars, sentences, averageSentence, paragraphs, dialogueRatio, comma, period, question, exclamation, ellipsis, summary }
}
