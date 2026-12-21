/**
 * Deterministic canon checks over structured entries and one chapter.
 *
 * The checks are explainable and model-free: numeric claims in canon details
 * are compared with sentences that mention the same entry, entries that share
 * a name/alias/base name are reported as ambiguous, and timeline entries with
 * reversed relative-order statements (先于/早于/后于/晚于/…/比…早/…/在…之前)
 * are reported. Ordering statements only use 2–3 character canon subjects as
 * names, so unrelated prose is not parsed as a timeline.
 */
import type { CanonEntry, CanonIssue } from './types.ts'

const DIGITS: Record<string, number> = {
  零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
}

const UNITS: Record<string, number> = {
  十: 10, 百: 100, 千: 1000,
}

/** One numeric claim such as `七封` or `2026年`. */
interface NumberClaim {
  readonly value: number
  readonly unit: string
  readonly text: string
  /** Surrounding text with the claim replaced by `#`, for cross-entry comparison. */
  readonly context: string
}

const CLAIM = /([0-9]+|[零一二三四五六七八九十百千万两]+)(封|把|名|位|个|只|件|条|张|本|柄|枚|块|口|匹|头|次|年|天|月|日|岁|人)/gu

/** Sentences that describe a change are not stable canon contradictions. */
const CHANGE_MARKER = /(只剩|还剩|剩下|余下|少了|丢了|不见|多出|减少|增加|变成|改为|变为|用了|花掉|送出|收回|收到|丢失)/u

type StateSide = 'positive' | 'negative'

/** One possession claim such as `持有佛怒唐莲`. */
interface PossessionClaim {
  readonly item: string
  readonly side: StateSide
}

const POSSESSION_POSITIVE = /(?:(?<!未)(?<!再)(?:持有|携带|带着|拿着))([^，。！？；;,\n]{1,12})/gu
const POSSESSION_NEGATIVE = /(?:未持有|不再持有|未携带|不再携带|已无)([^，。！？；;,\n]{1,12})/gu

/** Collect item-specific possession states for one subject. */
function possessionClaims(text: string, subject: string): PossessionClaim[] {
  const found = new Map<string, PossessionClaim>()
  for (const clause of clauses(text)) {
    if (!clause.includes(subject) || CHANGE_MARKER.test(clause)) continue
    const positive = [...clause.matchAll(POSSESSION_POSITIVE)]
      .map(match => match[1]?.trim() ?? '')
      .filter(item => item !== '')
    const negative = [...clause.matchAll(POSSESSION_NEGATIVE)]
      .map(match => match[1]?.trim() ?? '')
      .filter(item => item !== '')
    if (positive.length > 0 && negative.length > 0) continue
    for (const item of positive) found.set(`positive:${item}`, { item, side: 'positive' })
    for (const item of negative) found.set(`negative:${item}`, { item, side: 'negative' })
  }
  return [...found.values()]
}

interface StatePair {
  readonly label: string
  readonly positive: RegExp
  readonly negative: RegExp
}

/** High-confidence opposite states; entries outside this list stay unchecked. */
const STATE_PAIRS: readonly StatePair[] = [
  {
    label: '生死',
    positive: /(还活着|未死|没死|健在|尚在)/u,
    negative: /(死了|已死|身亡|死去|丧命|殒命|遇害|逝世)/u,
  },
  {
    label: '开合',
    positive: /(打开|开着|敞开)/u,
    negative: /(关闭|关上|锁着|封闭)/u,
  },
  {
    label: '允拒',
    positive: /((?<!不)同意|答应|准许|批准)/u,
    negative: /(拒绝|不同意|不答应|回绝|驳回)/u,
  },
  {
    label: '成败',
    positive: /((?<!没)(?<!未)成功|办成)/u,
    negative: /(失败|没成功|未成功|未能成功)/u,
  },
  {
    label: '在场',
    positive: /((?<!不)在场|(?<!未)出席)/u,
    negative: /(不在场|缺席|未出席)/u,
  },
]

function clauses(text: string): string[] {
  return text.split(/[。！？!?；;，,\n]+/u).map(clause => clause.trim()).filter(clause => clause !== '')
}

function stateSides(detail: string, subject: string, pair: StatePair): Set<StateSide> {
  const sides = new Set<StateSide>()
  for (const clause of clauses(detail)) {
    if (!clause.includes(subject)) continue
    const positive = pair.positive.test(clause)
    const negative = pair.negative.test(clause)
    if (positive && !negative) sides.add('positive')
    if (negative && !positive) sides.add('negative')
  }
  return sides
}

/**
 * Parse an Arabic or Chinese number used by a canon claim.
 * @param value - digits or Chinese numerals.
 * @returns the integer, or null when the text is not a number.
 */
export function parseChineseNumber(value: string): number | null {
  if (/^[0-9]+$/u.test(value)) {
    const parsed = Number(value)
    return Number.isSafeInteger(parsed) ? parsed : null
  }
  if (!/^[零一二三四五六七八九十百千万两]+$/u.test(value)) return null
  let total = 0
  let section = 0
  let number = 0
  for (const char of value) {
    const digit = DIGITS[char]
    if (digit !== undefined) {
      number = digit
      continue
    }
    if (char === '万') {
      total += (section + number) * 10_000
      section = 0
      number = 0
      continue
    }
    const unit = UNITS[char]
    if (unit === undefined) return null
    section += (number === 0 ? 1 : number) * unit
    number = 0
  }
  return total + section + number
}

const DATE_PATTERNS = [
  /(\d{4})年(\d{1,2})月(\d{1,2})日/gu,
  /(\d{4})-(\d{1,2})-(\d{1,2})/gu,
  /(\d{4})\/(\d{1,2})\/(\d{1,2})/gu,
]

const DATE_RAW_PATTERNS = [
  /^(\d{4})年(\d{1,2})月(\d{1,2})日$/u,
  /^(\d{4})-(\d{1,2})-(\d{1,2})$/u,
  /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/u,
]

const DATE_SOURCE = String.raw`\d{4}年\d{1,2}月\d{1,2}日|\d{4}-\d{1,2}-\d{1,2}|\d{4}/\d{1,2}/\d{1,2}`
const CHINESE_DATE_SOURCE = String.raw`[〇零○一二三四五六七八九]{4}年[一二三四五六七八九十]{1,3}月[一二三四五六七八九十]{1,3}日`
const DATE_RANGE_PATTERN = new RegExp(`(${DATE_SOURCE}|${CHINESE_DATE_SOURCE})\\s*(?:—|–|－|~|～|至|到)\\s*(${DATE_SOURCE}|${CHINESE_DATE_SOURCE})`, 'gu')
const CHINESE_DATE_PATTERN = new RegExp(CHINESE_DATE_SOURCE, 'gu')

const CHINESE_YEAR_DIGITS: Record<string, number> = {
  '〇': 0,
  '零': 0,
  '○': 0,
  '一': 1,
  '二': 2,
  '三': 3,
  '四': 4,
  '五': 5,
  '六': 6,
  '七': 7,
  '八': 8,
  '九': 9,
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

function daysInMonth(year: number, month: number): number {
  if (month < 1 || month > 12) return 0
  if (month === 2) return isLeapYear(year) ? 29 : 28
  return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0
}

interface TimelineDate {
  readonly raw: string
  readonly key: number
}

function parseTimelineDate(raw: string): TimelineDate | null {
  for (const pattern of DATE_RAW_PATTERNS) {
    const match = pattern.exec(raw)
    if (match === null) continue
    const year = Number(match[1])
    const month = Number(match[2])
    const day = Number(match[3])
    if (!Number.isInteger(year) || year < 1 || year > 9999) return null
    if (!Number.isInteger(month) || month < 1 || month > 12) return null
    if (!Number.isInteger(day) || day < 1 || day > daysInMonth(year, month)) return null
    return { raw, key: year * 10_000 + month * 100 + day }
  }
  return null
}

function parseChineseTimelineDate(raw: string): { raw: string; key: number; problem: string | null } | null {
  const match = /^([〇零○一二三四五六七八九]{4})年([一二三四五六七八九十]{1,3})月([一二三四五六七八九十]{1,3})日$/u.exec(raw)
  if (match === null) return null
  let year = 0
  for (const char of match[1] ?? '') {
    const digit = CHINESE_YEAR_DIGITS[char]
    if (digit === undefined) return null
    year = year * 10 + digit
  }
  const month = parseChineseNumber(match[2] ?? '')
  const day = parseChineseNumber(match[3] ?? '')
  if (month === null || day === null) {
    return { raw, key: 0, problem: '无法解析中文数字' }
  }
  let problem: string | null = null
  if (year < 1 || year > 9999) {
    problem = '年份必须在 1–9999'
  } else if (month < 1 || month > 12) {
    problem = '月份必须在 1–12'
  } else {
    const maxDay = daysInMonth(year, month)
    if (day < 1 || day > maxDay) problem = `该月只有 ${String(maxDay)} 天`
  }
  return { raw, key: year * 10_000 + month * 100 + day, problem }
}

function parseAnyTimelineDate(raw: string): TimelineDate | null {
  const arabic = parseTimelineDate(raw)
  if (arabic !== null) return arabic
  const chinese = parseChineseTimelineDate(raw)
  if (chinese === null || chinese.problem !== null) return null
  return { raw: chinese.raw, key: chinese.key }
}

function firstValidTimelineDate(text: string): TimelineDate | null {
  for (const pattern of DATE_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const parsed = parseTimelineDate(match[0])
      if (parsed !== null) return parsed
    }
  }
  for (const match of text.matchAll(CHINESE_DATE_PATTERN)) {
    const parsed = parseChineseTimelineDate(match[0])
    if (parsed !== null && parsed.problem === null) return { raw: parsed.raw, key: parsed.key }
  }
  return null
}

/** First explicit date found in chapter prose. */
export interface ProseTimelineDate {
  readonly raw: string
  readonly key: number
}

/**
 * Find the first valid explicit date in prose, Arabic or Chinese.
 * @param text - chapter prose.
 * @returns the date and sortable key, or null when none is valid.
 */
export function firstProseTimelineDate(text: string): ProseTimelineDate | null {
  const date = firstValidTimelineDate(text)
  return date === null ? null : { raw: date.raw, key: date.key }
}

/**
 * Flag dated chapters whose prose date is earlier than the previous dated chapter.
 * @param chapters - chapters in display order.
 * @returns deterministic `prose-date-order` warnings.
 */
export function checkChapterDateOrder(
  chapters: readonly { readonly id: string; readonly title: string; readonly order: number; readonly content: string }[],
): CanonIssue[] {
  const issues: CanonIssue[] = []
  let previous: { title: string; date: ProseTimelineDate } | null = null
  for (const chapter of [...chapters].sort((left, right) => left.order - right.order)) {
    const date = firstProseTimelineDate(chapter.content)
    if (date === null) continue
    if (previous !== null && date.key < previous.date.key) {
      issues.push({
        kind: 'prose-date-order',
        severity: 'warning',
        chapterId: chapter.id,
        chapterTitle: chapter.title,
        chapterOrder: chapter.order,
        message: `正文日期「${date.raw}」早于前文有日期的「${previous.title}」的「${previous.date.raw}」`,
        evidence: `${previous.title}: ${previous.date.raw} ↔ ${chapter.title}: ${date.raw}`,
      })
    }
    previous = { title: chapter.title, date }
  }
  return issues
}

function claims(text: string): NumberClaim[] {  const found = new Map<string, NumberClaim>()
  for (const match of text.matchAll(CLAIM)) {
    const raw = match[1] ?? ''
    const unit = match[2] ?? ''
    const value = parseChineseNumber(raw)
    if (value === null || unit === '') continue
    const index = match.index ?? 0
    const context = `${text.slice(0, index)}#${text.slice(index + match[0].length)}`.replace(/\s+/gu, '')
    const key = `${String(value)}:${unit}:${context}`
    if (!found.has(key)) found.set(key, { value, unit, text: match[0], context })
  }
  return [...found.values()]
}

function baseName(name: string): string {
  return name.replace(/[（(][^（）()]*[）)]$/u, '').trim()
}

function entrySubjects(entry: CanonEntry): string[] {
  const subjects = [entry.name, ...(entry.aliases ?? []), baseName(entry.name)]
  return [...new Set(subjects.map(subject => subject.trim()).filter(subject => subject !== ''))]
}

function sentences(content: string): string[] {
  return content
    .split(/[。！？!?…\n]+/u)
    .map(sentence => sentence.trim())
    .filter(sentence => sentence !== '')
}

function clip(value: string, limit: number): string {
  return value.length <= limit ? value : `${value.slice(0, limit)}…`
}

/** One relative-order claim such as `唐三先于小舞拜师`. */
interface OrderClaim {
  readonly earlier: string
  readonly later: string
  /** Text after the two names; different events are not compared. */
  readonly predicate: string
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}

function orderClaims(text: string, tokenPattern: string): OrderClaim[] {
  if (tokenPattern === '') return []
  const found: OrderClaim[] = []
  const patterns = [
    { expression: `(${tokenPattern})(?:先于|早于)(${tokenPattern})`, flip: false },
    { expression: `(${tokenPattern})(?:后于|晚于)(${tokenPattern})`, flip: true },
    { expression: `(${tokenPattern})比(${tokenPattern})(?:早|先)`, flip: false },
    { expression: `(${tokenPattern})比(${tokenPattern})(?:晚|后)`, flip: true },
    { expression: `(${tokenPattern})在(${tokenPattern})(?:之前|以前)`, flip: false },
    { expression: `(${tokenPattern})在(${tokenPattern})(?:之后|以后)`, flip: true },
  ] as const
  for (const { expression, flip } of patterns) {
    const regex = new RegExp(expression, 'gu')
    for (const match of text.matchAll(regex)) {
      const left = match[1] ?? ''
      const right = match[2] ?? ''
      if (left === '' || right === '' || left === right) continue
      const tailStart = (match.index ?? 0) + match[0].length
      const predicate = text.slice(tailStart).split(/[，,。；;！？!?\n]/u)[0]?.trim().slice(0, 20) ?? ''
      found.push({ earlier: flip ? right : left, later: flip ? left : right, predicate })
    }
  }
  return found
}

function orderPhrase(claim: OrderClaim): string {
  return `${claim.earlier}先于${claim.later}${claim.predicate}`
}

function reversedOrder(left: OrderClaim, right: OrderClaim): boolean {
  return left.predicate === right.predicate
    && left.earlier === right.later
    && left.later === right.earlier
}

/** Which contradiction families a canon check should include. */
export interface CanonCheckOptions {
  /** Compare canon entries with each other; defaults to true. */
  includeCanonConflicts?: boolean
  /** Compare canon entries with chapter prose; defaults to true. */
  includeProseConflicts?: boolean
  /** Book chapter count used to validate explicit chapter references; skipped when absent. */
  chapterCount?: number
}

/**
 * Check canon entries and optional chapter prose for contradictions.
 * @param entries - every canon entry in the book.
 * @param content - chapter prose.
 * @param options - contradiction families to include; both default to true.
 * @returns deterministic issues, warnings before informational notes.
 */
export function checkCanonEntries(
  entries: readonly CanonEntry[],
  content: string,
  options: CanonCheckOptions = {},
): CanonIssue[] {
  const includeCanon = options.includeCanonConflicts !== false
  const includeProse = options.includeProseConflicts !== false
  const issues: CanonIssue[] = []
  const chapterSentences = sentences(content)
  const seen = new Set<string>()

  for (const entry of entries) {
    const detail = entry.detail.trim()
    if (includeCanon && detail === '') {
      issues.push({
        kind: 'empty-detail',
        severity: 'info',
        entryId: entry.id,
        entryName: entry.name,
        message: `canon「${entry.name}」没有说明，检查依据不足`,
      })
    }
    const subjects = entrySubjects(entry)
    if (includeProse && !CHANGE_MARKER.test(detail)) {
      for (const sentence of chapterSentences) {
        if (CHANGE_MARKER.test(sentence)) continue
        for (const subject of subjects) {
          for (const pair of STATE_PAIRS) {
            const canonSides = stateSides(detail, subject, pair)
            if (canonSides.size !== 1) continue
            const proseSides = stateSides(sentence, subject, pair)
            if (proseSides.size !== 1) continue
            const canonSide = [...canonSides][0]
            const proseSide = [...proseSides][0]
            if (canonSide === undefined || proseSide === undefined || canonSide === proseSide) continue
            const key = `state-prose:${entry.id}:${subject}:${pair.label}:${sentence}`
            if (seen.has(key)) continue
            seen.add(key)
            issues.push({
              kind: 'state-conflict',
              severity: 'warning',
              entryId: entry.id,
              entryName: entry.name,
              message: `canon「${entry.name}」写「${subject}」${pair.label}状态，本章写相反状态`,
              evidence: clip(sentence, 160),
            })
          }
        }
      }
      for (const subject of subjects) {
        const canonPossessions = possessionClaims(detail, subject)
        if (canonPossessions.length === 0) continue
        for (const sentence of chapterSentences) {
          if (CHANGE_MARKER.test(sentence)) continue
          const prosePossessions = possessionClaims(sentence, subject)
          for (const canonClaim of canonPossessions) {
            for (const proseClaim of prosePossessions) {
              if (canonClaim.item !== proseClaim.item || canonClaim.side === proseClaim.side) continue
              const key = `possession-prose:${entry.id}:${subject}:${canonClaim.item}:${sentence}`
              if (seen.has(key)) continue
              seen.add(key)
              issues.push({
                kind: 'state-conflict',
                severity: 'warning',
                entryId: entry.id,
                entryName: entry.name,
                message: `canon「${entry.name}」写「${subject}」持有「${canonClaim.item}」，本章写相反状态`,
                evidence: clip(sentence, 160),
              })
            }
          }
        }
      }
    }
    if (includeProse) {
      const canonClaims = claims(`${entry.name} ${detail}`)
      if (canonClaims.length === 0) continue
      for (const sentence of chapterSentences) {
        if (!subjects.some(subject => sentence.includes(subject))) continue
        if (CHANGE_MARKER.test(sentence)) continue
        for (const clause of sentence.split(/[，,；;]+/u)) {
          if (!subjects.some(subject => clause.includes(subject))) continue
          const proseClaims = claims(clause)
          const valuesByUnit = new Map<string, Set<number>>()
          for (const proseClaim of proseClaims) {
            const values = valuesByUnit.get(proseClaim.unit) ?? new Set<number>()
            values.add(proseClaim.value)
            valuesByUnit.set(proseClaim.unit, values)
          }
          for (const canonClaim of canonClaims) {
            const seenValues = valuesByUnit.get(canonClaim.unit)
            if (seenValues !== undefined && seenValues.size > 1) continue
            for (const proseClaim of proseClaims) {
              if (proseClaim.unit !== canonClaim.unit || proseClaim.value === canonClaim.value) continue
              const key = `${entry.id}:${canonClaim.unit}:${String(canonClaim.value)}:${String(proseClaim.value)}`
              if (seen.has(key)) continue
              seen.add(key)
              issues.push({
                kind: 'number-conflict',
                severity: 'warning',
                entryId: entry.id,
                entryName: entry.name,
                message: `canon「${entry.name}」写「${canonClaim.text}」，本章出现「${proseClaim.text}」`,
                evidence: clip(sentence, 160),
              })
            }
          }
        }
      }
    }
  }

  const timelineEntries = entries.filter(entry => entry.kind === 'timeline' && entry.detail.trim() !== '')
  if (timelineEntries.length > 0) {
    const orderTokens = [...new Set(entries.flatMap(entry => entrySubjects(entry)))]
      .filter(token => token.length >= 2 && token.length <= 3)
      .sort((left, right) => right.length - left.length)
    const tokenPattern = orderTokens.map(escapeRegExp).join('|')
    const claimsByEntry = new Map(timelineEntries.map(entry => [entry.id, orderClaims(entry.detail, tokenPattern)]))
    if (includeCanon) {
      for (let leftIndex = 0; leftIndex < timelineEntries.length; leftIndex++) {
        const left = timelineEntries[leftIndex]
        if (left === undefined) continue
        for (let rightIndex = leftIndex + 1; rightIndex < timelineEntries.length; rightIndex++) {
          const right = timelineEntries[rightIndex]
          if (right === undefined) continue
          for (const leftClaim of claimsByEntry.get(left.id) ?? []) {
            for (const rightClaim of claimsByEntry.get(right.id) ?? []) {
              if (!reversedOrder(leftClaim, rightClaim)) continue
              const key = `timeline:${[left.id, right.id].sort().join(':')}:${orderPhrase(leftClaim)}`
              if (seen.has(key)) continue
              seen.add(key)
              issues.push({
                kind: 'timeline-conflict',
                severity: 'warning',
                entryId: left.id,
                entryName: left.name,
                message: `时间线「${left.name}」写「${orderPhrase(leftClaim)}」，「${right.name}」写相反顺序`,
                evidence: `${left.name}: ${clip(left.detail, 60)} ↔ ${right.name}: ${clip(right.detail, 60)}`,
              })
            }
          }
        }
      }
    }
    if (includeProse) {
      for (const entry of timelineEntries) {
        const claims = claimsByEntry.get(entry.id) ?? []
        if (claims.length === 0) continue
        const subjects = entrySubjects(entry)
        for (const sentence of chapterSentences) {
          if (!subjects.some(subject => sentence.includes(subject))) continue
          const proseClaims = orderClaims(sentence, tokenPattern)
          for (const claim of claims) {
            if (!proseClaims.some(proseClaim => reversedOrder(claim, proseClaim))) continue
            const key = `timeline-prose:${entry.id}:${orderPhrase(claim)}:${sentence}`
            if (seen.has(key)) continue
            seen.add(key)
            issues.push({
              kind: 'timeline-conflict',
              severity: 'warning',
              entryId: entry.id,
              entryName: entry.name,
              message: `时间线「${entry.name}」写「${orderPhrase(claim)}」，本章写相反顺序`,
              evidence: clip(sentence, 160),
            })
          }
        }
      }
    }
  }

  if (includeCanon && options.chapterCount !== undefined) {
    const chapterCount = options.chapterCount
    for (const entry of entries) {
      if (entry.kind !== 'timeline') continue
      for (const match of entry.detail.matchAll(/第([零一二三四五六七八九十百千万两0-9]+)(?:章|回)/gu)) {
        const raw = match[1]
        if (raw === undefined) continue
        const chapterNumber = parseChineseNumber(raw)
        if (chapterNumber === null) continue
        if (chapterNumber >= 1 && chapterNumber <= chapterCount) continue
        const key = `timeline-reference:${entry.id}:${raw}`
        if (seen.has(key)) continue
        seen.add(key)
        issues.push({
          kind: 'timeline-reference',
          severity: 'warning',
          entryId: entry.id,
          entryName: entry.name,
          message: chapterNumber < 1
            ? `时间线「${entry.name}」引用「第${raw}章」，章号必须从 1 开始`
            : `时间线「${entry.name}」引用「第${raw}章」，超出本书 ${String(chapterCount)} 章`,
          evidence: clip(entry.detail, 120),
        })
      }
    }
  }

  if (includeCanon) {
    for (const entry of entries) {
      if (entry.kind !== 'timeline') continue
      for (const pattern of DATE_PATTERNS) {
        for (const match of entry.detail.matchAll(pattern)) {
          const raw = match[0]
          const year = Number(match[1])
          const month = Number(match[2])
          const day = Number(match[3])
          let problem: string | null = null
          if (!Number.isInteger(year) || year < 1 || year > 9999) {
            problem = '年份必须在 1–9999'
          } else if (!Number.isInteger(month) || month < 1 || month > 12) {
            problem = '月份必须在 1–12'
          } else {
            const maxDay = daysInMonth(year, month)
            if (!Number.isInteger(day) || day < 1 || day > maxDay) {
              problem = `该月只有 ${String(maxDay)} 天`
            }
          }
          if (problem === null) continue
          const key = `timeline-date:${entry.id}:${raw}`
          if (seen.has(key)) continue
          seen.add(key)
          issues.push({
            kind: 'timeline-date',
            severity: 'warning',
            entryId: entry.id,
            entryName: entry.name,
            message: `时间线「${entry.name}」的日期「${raw}」不是有效日期（${problem}）`,
            evidence: clip(entry.detail, 120),
          })
        }
      }
    }
  }

  if (includeCanon) {
    for (const entry of entries) {
      if (entry.kind !== 'timeline') continue
      for (const match of entry.detail.matchAll(CHINESE_DATE_PATTERN)) {
        const raw = match[0]
        const parsed = parseChineseTimelineDate(raw)
        if (parsed === null || parsed.problem === null) continue
        const key = `timeline-date:${entry.id}:${raw}`
        if (seen.has(key)) continue
        seen.add(key)
        issues.push({
          kind: 'timeline-date',
          severity: 'warning',
          entryId: entry.id,
          entryName: entry.name,
          message: `时间线「${entry.name}」的日期「${raw}」不是有效日期（${parsed.problem}）`,
          evidence: clip(entry.detail, 120),
        })
      }
    }
  }

  if (includeCanon) {
    for (const entry of entries) {
      if (entry.kind !== 'timeline') continue
      for (const match of entry.detail.matchAll(DATE_RANGE_PATTERN)) {
        const raw = match[0]
        const start = parseAnyTimelineDate(match[1] ?? '')
        const end = parseAnyTimelineDate(match[2] ?? '')
        if (start === null || end === null || start.key <= end.key) continue
        const key = `timeline-date-range:${entry.id}:${raw}`
        if (seen.has(key)) continue
        seen.add(key)
        issues.push({
          kind: 'timeline-date-range',
          severity: 'warning',
          entryId: entry.id,
          entryName: entry.name,
          message: `时间线「${entry.name}」的日期区间「${raw}」起点 ${start.raw} 晚于终点 ${end.raw}`,
          evidence: clip(entry.detail, 120),
        })
      }
    }
  }

  if (includeCanon) {
    const dated = entries
      .filter(entry => entry.kind === 'timeline')
      .map(entry => ({ entry, tokens: new Set(entrySubjects(entry)), date: firstValidTimelineDate(entry.detail) }))
      .filter((item): item is { entry: CanonEntry; tokens: Set<string>; date: TimelineDate } => item.date !== null)
    if (dated.length >= 2) {
      const orderTokens = [...new Set(entries.flatMap(entry => entrySubjects(entry)))]
        .filter(token => token.length >= 2 && token.length <= 3)
        .sort((left, right) => right.length - left.length)
      if (orderTokens.length > 0) {
        const tokenPattern = orderTokens.map(escapeRegExp).join('|')
        for (const source of dated) {
          for (const claim of orderClaims(source.entry.detail, tokenPattern)) {
            const earlier = dated.find(item => item.tokens.has(claim.earlier) || item.entry.name.includes(claim.earlier))
            const later = dated.find(item => item.tokens.has(claim.later) || item.entry.name.includes(claim.later))
            if (earlier === undefined || later === undefined || earlier.entry.id === later.entry.id) continue
            if (earlier.date.key <= later.date.key) continue
            const key = `timeline-date-order:${[earlier.entry.id, later.entry.id].sort().join(':')}:${claim.earlier}:${claim.later}`
            if (seen.has(key)) continue
            seen.add(key)
            issues.push({
              kind: 'timeline-date-order',
              severity: 'warning',
              entryId: source.entry.id,
              entryName: source.entry.name,
              message: `时间线「${source.entry.name}」写「${orderPhrase(claim)}」，但「${earlier.entry.name}」的日期 ${earlier.date.raw} 晚于「${later.entry.name}」的日期 ${later.date.raw}`,
              evidence: `${source.entry.name}: ${clip(source.entry.detail, 60)} ↔ ${earlier.entry.name}: ${earlier.date.raw} ↔ ${later.entry.name}: ${later.date.raw}`,
            })
          }
        }
      }
    }
  }

  if (includeCanon) {
    const orderNodes = entries
      .filter(entry => entry.kind === 'timeline')
      .map(entry => ({ entry, tokens: new Set(entrySubjects(entry)) }))
    const orderTokens = [...new Set(entries.flatMap(entry => entrySubjects(entry)))]
      .filter(token => token.length >= 2 && token.length <= 3)
      .sort((left, right) => right.length - left.length)
    if (orderNodes.length >= 2 && orderTokens.length > 0) {
      const tokenPattern = orderTokens.map(escapeRegExp).join('|')
      const findNode = (token: string): { entry: CanonEntry; tokens: Set<string> } | undefined => (
        orderNodes.find(item => item.tokens.has(token) || item.entry.name.includes(token))
      )
      const edges: Array<{ from: string; to: string; source: CanonEntry }> = []
      for (const node of orderNodes) {
        for (const claim of orderClaims(node.entry.detail, tokenPattern)) {
          const earlier = findNode(claim.earlier)
          const later = findNode(claim.later)
          if (earlier === undefined || later === undefined || earlier.entry.id === later.entry.id) continue
          edges.push({ from: earlier.entry.id, to: later.entry.id, source: node.entry })
        }
      }
      if (edges.length > 0) {
        const adjacency = new Map<string, string[]>()
        for (const edge of edges) {
          const targets = adjacency.get(edge.from) ?? []
          targets.push(edge.to)
          adjacency.set(edge.from, targets)
        }
        const visiting = new Set<string>()
        const settled = new Set<string>()
        const stack: string[] = []
        const cycleRef: { nodes: string[] | null } = { nodes: null }
        const visit = (id: string): boolean => {
          visiting.add(id)
          stack.push(id)
          for (const next of adjacency.get(id) ?? []) {
            if (settled.has(next)) continue
            if (visiting.has(next)) {
              const start = stack.indexOf(next)
              if (start >= 0) {
                const nodes = [...stack.slice(start), next]
                cycleRef.nodes = nodes
                return true
              }
              continue
            }
            if (visit(next)) return true
          }
          stack.pop()
          visiting.delete(id)
          settled.add(id)
          return false
        }
        for (const node of orderNodes) {
          if (settled.has(node.entry.id) || visiting.has(node.entry.id)) continue
          if (visit(node.entry.id)) break
        }
        const cycleIds = cycleRef.nodes
        if (cycleIds !== null) {
          const names = cycleIds.map(id => orderNodes.find(node => node.entry.id === id)?.entry.name ?? id)
          const key = `timeline-order-cycle:${cycleIds.slice(0, -1).sort().join(':')}`
          if (!seen.has(key)) {
            seen.add(key)
            const evidence = cycleIds.slice(0, -1).map((from, index) => {
              const to = cycleIds[index + 1]
              const edge = edges.find(item => item.from === from && item.to === to)
              return edge === undefined ? '' : `${edge.source.name}: ${clip(edge.source.detail, 60)}`
            }).filter(part => part !== '').join(' ↔ ')
            issues.push({
              kind: 'timeline-order-cycle',
              severity: 'warning',
              entryId: cycleIds[0] ?? '',
              entryName: names[0] ?? '',
              message: `时间线存在循环先后：${names.join(' → ')}`,
              evidence,
            })
          }
        }
      }
    }
  }

  if (includeCanon) {
    interface ChainEdge { from: string; to: string; source: CanonEntry }
    const chainNodes = entries
      .filter(entry => entry.kind === 'timeline')
      .map(entry => ({ entry, tokens: new Set(entrySubjects(entry)), date: firstValidTimelineDate(entry.detail) }))
    const datedById = new Map<string, TimelineDate>()
    for (const node of chainNodes) {
      if (node.date !== null) datedById.set(node.entry.id, node.date)
    }
    const orderTokens = [...new Set(entries.flatMap(entry => entrySubjects(entry)))]
      .filter(token => token.length >= 2 && token.length <= 3)
      .sort((left, right) => right.length - left.length)
    if (datedById.size >= 2 && orderTokens.length > 0) {
      const tokenPattern = orderTokens.map(escapeRegExp).join('|')
      const findNode = (token: string): (typeof chainNodes)[number] | undefined => (
        chainNodes.find(item => item.tokens.has(token) || item.entry.name.includes(token))
      )
      const adjacency = new Map<string, ChainEdge[]>()
      for (const node of chainNodes) {
        for (const claim of orderClaims(node.entry.detail, tokenPattern)) {
          const earlier = findNode(claim.earlier)
          const later = findNode(claim.later)
          if (earlier === undefined || later === undefined || earlier.entry.id === later.entry.id) continue
          const targets = adjacency.get(earlier.entry.id) ?? []
          targets.push({ from: earlier.entry.id, to: later.entry.id, source: node.entry })
          adjacency.set(earlier.entry.id, targets)
        }
      }
      for (const [from, sourceDate] of datedById) {
        const parent = new Map<string, ChainEdge>()
        const queue = [from]
        const visited = new Set([from])
        while (queue.length > 0) {
          const current = queue.shift()
          if (current === undefined) break
          for (const edge of adjacency.get(current) ?? []) {
            if (visited.has(edge.to)) continue
            visited.add(edge.to)
            parent.set(edge.to, edge)
            queue.push(edge.to)
          }
        }
        for (const [to, targetDate] of datedById) {
          if (to === from || sourceDate.key <= targetDate.key) continue
          const path: ChainEdge[] = []
          let current = to
          let connected = true
          while (current !== from) {
            const edge = parent.get(current)
            if (edge === undefined) {
              connected = false
              break
            }
            path.unshift(edge)
            current = edge.from
          }
          if (!connected) continue
          if (path.length === 1 && datedById.has(path[0]?.source.id ?? '')) continue
          const key = `timeline-date-chain:${[from, to].sort().join(':')}`
          if (seen.has(key)) continue
          seen.add(key)
          const sourceName = chainNodes.find(node => node.entry.id === from)?.entry.name ?? from
          const targetName = chainNodes.find(node => node.entry.id === to)?.entry.name ?? to
          issues.push({
            kind: 'timeline-date-chain',
            severity: 'warning',
            entryId: from,
            entryName: sourceName,
            message: `时间线「${sourceName}」日期 ${sourceDate.raw} 晚于「${targetName}」日期 ${targetDate.raw}，但先后链要求它更早`,
            evidence: path.map(edge => `${edge.source.name}: ${clip(edge.source.detail, 60)}`).join(' ↔ '),
          })
        }
      }
    }
  }

  const tokens = entries.map(entry => ({
    entry,
    tokens: new Set([entry.name, ...(entry.aliases ?? []), baseName(entry.name)]
      .map(token => token.trim())
      .filter(token => token !== '')),
  }))
  if (includeCanon) {
    for (let leftIndex = 0; leftIndex < tokens.length; leftIndex++) {
      const left = tokens[leftIndex]
      if (left === undefined) continue
      for (let rightIndex = leftIndex + 1; rightIndex < tokens.length; rightIndex++) {
        const right = tokens[rightIndex]
        if (right === undefined) continue
        for (const token of left.tokens) {
          if (!right.tokens.has(token)) continue
          const key = `alias:${[left.entry.id, right.entry.id].sort().join(':')}:${token}`
          if (seen.has(key)) continue
          seen.add(key)
          issues.push({
            kind: 'alias-collision',
            severity: 'warning',
            entryId: left.entry.id,
            entryName: left.entry.name,
            message: `canon「${left.entry.name}」与「${right.entry.name}」共用名称/别名/基础名「${token}」`,
            evidence: `${left.entry.name} ↔ ${right.entry.name}`,
          })
        }
      }
    }
  }

  if (includeCanon) {
    for (let leftIndex = 0; leftIndex < entries.length; leftIndex++) {
      const left = entries[leftIndex]
      if (left === undefined) continue
      const leftSubjects = entrySubjects(left)
      for (let rightIndex = leftIndex + 1; rightIndex < entries.length; rightIndex++) {
        const right = entries[rightIndex]
        if (right === undefined) continue
        if (CHANGE_MARKER.test(`${left.detail} ${right.detail}`)) continue
        const rightSubjects = new Set(entrySubjects(right))
        const shared = leftSubjects.filter(subject => rightSubjects.has(subject))
        if (shared.length === 0) continue
        for (const subject of shared) {
          for (const pair of STATE_PAIRS) {
            const leftSides = stateSides(left.detail, subject, pair)
            const rightSides = stateSides(right.detail, subject, pair)
            if (leftSides.size !== 1 || rightSides.size !== 1) continue
            const leftSide = [...leftSides][0]
            const rightSide = [...rightSides][0]
            if (leftSide === undefined || rightSide === undefined || leftSide === rightSide) continue
            const key = `state:${[left.id, right.id].sort().join(':')}:${subject}:${pair.label}`
            if (seen.has(key)) continue
            seen.add(key)
            issues.push({
              kind: 'state-conflict',
              severity: 'warning',
              entryId: left.id,
              entryName: left.name,
              message: `canon「${left.name}」与「${right.name}」对「${subject}」的${pair.label}状态相反`,
              evidence: `${left.name}: ${clip(left.detail, 60)} ↔ ${right.name}: ${clip(right.detail, 60)}`,
            })
          }
          const leftPossessions = possessionClaims(left.detail, subject)
          const rightPossessions = possessionClaims(right.detail, subject)
          for (const leftClaim of leftPossessions) {
            for (const rightClaim of rightPossessions) {
              if (leftClaim.item !== rightClaim.item || leftClaim.side === rightClaim.side) continue
              const key = `possession:${[left.id, right.id].sort().join(':')}:${subject}:${leftClaim.item}`
              if (seen.has(key)) continue
              seen.add(key)
              issues.push({
                kind: 'state-conflict',
                severity: 'warning',
                entryId: left.id,
                entryName: left.name,
                message: `canon「${left.name}」与「${right.name}」对「${subject}」持有「${leftClaim.item}」的状态相反`,
                evidence: `${left.name}: ${clip(left.detail, 60)} ↔ ${right.name}: ${clip(right.detail, 60)}`,
              })
            }
          }
        }
      }
    }
  }

  if (includeCanon) {
    for (let leftIndex = 0; leftIndex < entries.length; leftIndex++) {
      const left = entries[leftIndex]
      if (left === undefined) continue
      const leftTokens = new Set(entrySubjects(left))
      for (let rightIndex = leftIndex + 1; rightIndex < entries.length; rightIndex++) {
        const right = entries[rightIndex]
        if (right === undefined) continue
        if (!entrySubjects(right).some(token => leftTokens.has(token))) continue
        if (CHANGE_MARKER.test(`${left.detail} ${right.detail}`)) continue
        const leftClaims = claims(left.detail)
        const rightClaims = claims(right.detail)
        for (const leftClaim of leftClaims) {
          for (const rightClaim of rightClaims) {
            if (leftClaim.unit !== rightClaim.unit
              || leftClaim.value === rightClaim.value
              || leftClaim.context !== rightClaim.context) continue
            const key = `conflict:${[left.id, right.id].sort().join(':')}:${leftClaim.text}:${rightClaim.text}:${leftClaim.context}`
            if (seen.has(key)) continue
            seen.add(key)
            issues.push({
              kind: 'conflict',
              severity: 'warning',
              entryId: left.id,
              entryName: left.name,
              message: `canon「${left.name}」写「${leftClaim.text}」，「${right.name}」写「${rightClaim.text}」`,
              evidence: `${left.name}: ${clip(left.detail, 60)} ↔ ${right.name}: ${clip(right.detail, 60)}`,
            })
          }
        }
      }
    }
  }

  return issues.sort((left, right) => {
    if (left.severity !== right.severity) return left.severity === 'warning' ? -1 : 1
    return left.message.localeCompare(right.message)
  })
}

/**
 * Distinguish generated branch identities, including deleted branches, from author-defined labels.
 * @param id - exception scope or branch selector value.
 * @returns whether this id belongs to the physical branch namespace.
 */
export function isFanficBranchId(id: string): boolean {
  return /^branch-[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/iu.test(id)
}
