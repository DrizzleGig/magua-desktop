/** Derived role-play signals: affinity, emotion, and memory excerpts from local chat. */
import type { CharacterMessage } from './characters.ts'

/** Emotion buckets the stage shows. */
export type Emotion = 'happy' | 'sad' | 'angry' | 'calm'

const POSITIVE = ['喜欢', '谢谢', '开心', '高兴', '愿意', '温柔', '笑', '爱你', '好棒', '安心']
const NEGATIVE = ['讨厌', '滚', '生气', '难过', '害怕', '拒绝', '哭', '恨', '走开', '失望']
const HAPPY = ['笑', '开心', '高兴', '哈哈', '谢谢', '喜欢', '好棒']
const SAD = ['难过', '哭', '失落', '寂寞', '心痛', '遗憾']
const ANGRY = ['生气', '愤怒', '滚', '讨厌', '恨', '怒']

/**
 * Rough affinity from dialogue words, centered on 50 and clamped to 0-100.
 * The stage labels it as an estimate, not a model judgment.
 * @param messages - thread messages.
 * @returns affinity 0-100.
 */
export function affinityScore(messages: readonly CharacterMessage[]): number {
  let score = 50
  for (const message of messages) {
    for (const word of POSITIVE) if (message.text.includes(word)) score += 2
    for (const word of NEGATIVE) if (message.text.includes(word)) score -= 2
  }
  return Math.max(0, Math.min(100, score))
}

/**
 * Classify one line into an emotion bucket.
 * @param text - dialogue text.
 * @returns the first matching bucket, calm when none matches.
 */
export function emotionOf(text: string): Emotion {
  if (ANGRY.some(word => text.includes(word))) return 'angry'
  if (SAD.some(word => text.includes(word))) return 'sad'
  if (HAPPY.some(word => text.includes(word))) return 'happy'
  return 'calm'
}

/**
 * Emotion of the latest character line.
 * @param messages - thread messages.
 * @returns the latest character emotion, calm when the thread has no character line.
 */
export function latestEmotion(messages: readonly CharacterMessage[]): Emotion {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message !== undefined && message.role === 'character') return emotionOf(message.text)
  }
  return 'calm'
}

/**
 * Memory entries: pinned lines first, then the longest recent character lines.
 * @param messages - thread messages.
 * @param limit - maximum entries.
 * @returns excerpts with their source message.
 */
export function memoryEntries(messages: readonly CharacterMessage[], limit = 5): CharacterMessage[] {
  const pinned = messages.filter(message => message.pinned === true)
  const recent = messages
    .filter(message => message.pinned !== true && message.role === 'character')
    .slice(-8)
    .sort((left, right) => right.text.length - left.text.length)
  return [...pinned, ...recent].slice(0, limit)
}

/**
 * Detect a stage action line written in parentheses or starting with an asterisk.
 * Actions render in a quieter style than spoken dialogue.
 * @param text - dialogue or action text.
 * @returns whether the line reads as an action.
 */
export function isActionLine(text: string): boolean {
  const trimmed = text.trim()
  return trimmed.startsWith('（') || trimmed.startsWith('(') || trimmed.startsWith('*')
}
