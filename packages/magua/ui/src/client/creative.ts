/** Creative-mode helpers: note templates, random premises, and local structure extraction. */
import { CREATIVE_BODY_MAX_CHARS } from '@magua/novel-core'
import type { Material } from '@magua/novel-core/types'

export { CREATIVE_BODY_MAX_CHARS }

/** Library space that creative notes are filed under. */
export const CREATIVE_SPACE = 'magua.creative'

/** Browser-storage key for unsaved creative-note edits, keyed by note id. */
export const CREATIVE_NOTE_DRAFTS_KEY = 'magua.creative.noteDrafts'

/** Minimal browser storage surface used by the creative-note draft helpers. */
export interface CreativeDraftStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Unsaved title/body edits for one creative note. */
export interface CreativeNoteDraft {
  /** Current title field value. */
  readonly title: string
  /** Current body field value. */
  readonly body: string
}

/**
 * Read saved creative-note drafts. Malformed or absent storage reads as none.
 * @param storage - browser storage.
 * @returns drafts keyed by note id.
 */
export function loadCreativeNoteDrafts(storage: CreativeDraftStorage): Record<string, CreativeNoteDraft> {
  try {
    const raw = storage.getItem(CREATIVE_NOTE_DRAFTS_KEY)
    if (raw === null || raw === '') return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    const drafts: Record<string, CreativeNoteDraft> = {}
    for (const [id, value] of Object.entries(parsed)) {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) continue
      const record = value as Record<string, unknown>
      if (typeof record.title !== 'string' || typeof record.body !== 'string') continue
      drafts[id] = { title: record.title, body: record.body }
    }
    return drafts
  } catch {
    // Unreadable drafts must not break the editor; start without them.
    return {}
  }
}

/**
 * Save or clear one creative-note draft. Best effort: a failed write leaves
 * the live editor fields in place.
 * @param storage - browser storage.
 * @param noteId - note whose draft is changed.
 * @param draft - current title/body, or null to clear the draft.
 */
export function saveCreativeNoteDraft(
  storage: CreativeDraftStorage,
  noteId: string,
  draft: CreativeNoteDraft | null,
): void {
  try {
    const drafts = loadCreativeNoteDrafts(storage)
    if (draft === null) delete drafts[noteId]
    else drafts[noteId] = { title: draft.title, body: draft.body }
    storage.setItem(CREATIVE_NOTE_DRAFTS_KEY, JSON.stringify(drafts))
  } catch {
    // The draft is best effort; the live editor fields still hold the edits.
  }
}

/**
 * Whether a material belongs in the creative desk.
 * Legacy global notes (no book id) stay readable; new notes carry the creative space.
 * @param material - material record.
 * @returns whether the note is creative-owned or legacy-global.
 */
export function isCreativeNote(material: Material): boolean {
  return material.kind === 'note' && (material.bookId === CREATIVE_SPACE || material.bookId === null)
}

/** Fixed template ids the rail offers. */
export const TEMPLATE_IDS = ['character', 'scene', 'conflict', 'opening', 'twist'] as const

/** One template the author can start a note from. */
export type TemplateId = typeof TEMPLATE_IDS[number]

/** A declaration rule that blocks creative export for the current draft. */
export type CreativeDraftIssue = 'body-empty' | 'body-too-long'

/** Declaration preflight result derived from the current title and body inputs. */
export type CreativeDraftReport =
  | {
    /** Whether both export actions accept the current title and body. */
    readonly ok: true
    /** Current body length in JavaScript UTF-16 code units. */
    readonly bodyChars: number
    /** Declaration rules that blocked export; empty when the draft passes. */
    readonly issues: readonly []
    /** Whether export replaces a blank title with the localized untitled fallback. */
    readonly titleWillFallback: boolean
  }
  | {
    /** Whether both export actions accept the current title and body. */
    readonly ok: false
    /** Current body length in JavaScript UTF-16 code units. */
    readonly bodyChars: number
    /** Declaration rules that blocked export, in report order. */
    readonly issues: readonly CreativeDraftIssue[]
    /** Whether export replaces a blank title with the localized untitled fallback. */
    readonly titleWillFallback: boolean
  }

/**
 * Check the current title and body against the declaration rules export enforces.
 * A blank title does not block export because both export actions replace it with the untitled fallback.
 * @param title - current title input.
 * @param body - current raw body input.
 * @returns the derived report; `bodyChars` counts UTF-16 code units after trimming,
 * matching the host validator.
 */
export function creativeDraftReport(title: string, body: string): CreativeDraftReport {
  const issues: CreativeDraftIssue[] = []
  const trimmedBody = body.trim()
  if (trimmedBody === '') issues.push('body-empty')
  if (trimmedBody.length > CREATIVE_BODY_MAX_CHARS) issues.push('body-too-long')
  const titleWillFallback = title.trim() === ''
  if (issues.length === 0) {
    return { ok: true, bodyChars: trimmedBody.length, issues: [], titleWillFallback }
  }
  return { ok: false, bodyChars: trimmedBody.length, issues, titleWillFallback }
}

/** Fields the structure panel extracts from free notes. */
export const STRUCTURE_FIELDS = ['character', 'place', 'conflict', 'hook'] as const

/** One extracted field. */
export type StructureField = typeof STRUCTURE_FIELDS[number]

/** A random premise the rail offers. */
export interface Premise {
  genre: string
  place: string
  hero: string
  conflict: string
  twist: string
}

const GENRES = ['悬疑', '志怪', '武侠', '科幻', '都市', '童话', '历史', '校园']
const PLACES = ['雨夜的旧书店', '停摆的钟楼', '海边的灯塔', '废弃的地铁站', '长满青苔的戏台', '高原上的气象站', '深夜的便利店', '无人的候车厅']
const HEROES = ['欠债的验尸人', '失忆的说书先生', '替人写信的少女', '被除名的捕快', '不会做梦的医生', '退休的魔术师', '守着旧唱片的店主', '刚入行的守夜人']
const CONFLICTS = ['必须在七天内找回一件被偷走的东西', '要替一个死人完成承诺', '被要求证明一件所有人都否认的事', '只有一次开口的机会', '必须在日出前离开这座城', '要在一场葬礼上找出凶手']
const TWISTS = ['委托人其实早已死去', '关键证物来自未来', '主角自己就是被追查的人', '所有人都在重复同一天', '真相藏在主角的名字里', '幕后人一直在帮他']

/**
 * Pick one random premise.
 * @param rng - random source in [0, 1); injected for tests.
 * @returns a premise combining one item from each bank.
 */
export function randomPremise(rng: () => number = Math.random): Premise {
  const pick = (items: readonly string[]): string => items[Math.floor(rng() * items.length) % items.length] ?? items[0] ?? ''
  return {
    genre: pick(GENRES),
    place: pick(PLACES),
    hero: pick(HEROES),
    conflict: pick(CONFLICTS),
    twist: pick(TWISTS),
  }
}

/**
 * Extract labelled fields from a note.
 * A field starts with its localized label followed by a colon; text on later
 * lines belongs to the field until the next label.
 * @param body - note body.
 * @param labels - localized labels keyed by field.
 * @returns one trimmed value per field, empty when absent.
 */
export function extractStructure(
  body: string,
  labels: Record<StructureField, string>,
): Record<StructureField, string> {
  const result: Record<StructureField, string> = { character: '', place: '', conflict: '', hook: '' }
  const labelToField = new Map<string, StructureField>()
  for (const field of STRUCTURE_FIELDS) labelToField.set(labels[field], field)
  let current: StructureField | null = null
  for (const rawLine of body.split(/\r?\n/u)) {
    const line = rawLine.trim()
    if (line === '') continue
    let matched: { field: StructureField; rest: string } | null = null
    for (const [label, field] of labelToField) {
      if (line === label || line.startsWith(`${label}：`) || line.startsWith(`${label}:`)) {
        matched = { field, rest: line.replace(new RegExp(`^${label}[：:]?\\s*`, 'u'), '') }
        break
      }
    }
    if (matched !== null) {
      current = matched.field
      result[matched.field] = matched.rest.trim()
      continue
    }
    if (current !== null) {
      result[current] = result[current] === '' ? line : `${result[current]}\n${line}`
    }
  }
  return result
}

/**
 * Compose the markdown body saved for one extracted structure.
 * @param structure - extracted fields.
 * @param labels - localized labels keyed by field.
 * @returns labelled lines for the fields that have content.
 */
export function structureToBody(
  structure: Record<StructureField, string>,
  labels: Record<StructureField, string>,
): string {
  return STRUCTURE_FIELDS
    .filter(field => structure[field].trim() !== '')
    .map(field => `${labels[field]}：${structure[field].trim()}`)
    .join('\n')
}
