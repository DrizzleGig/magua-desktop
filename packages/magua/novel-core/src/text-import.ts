/**
 * Plain-text novel parsing and decoding for the import path.
 *
 * The parser is pure: it never touches the filesystem and never decides where
 * prose goes. `NovelLibrary.importTextBook` is the only writer, and the Host
 * validates the source path and size before calling this module.
 */

import { TextDecoder } from 'node:util'
import { NovelError } from './errors.ts'

/** Character encoding accepted for one plain-text source. */
export type TextEncoding = 'utf-8' | 'gb18030'

/** One decoded source file. */
export interface DecodedNovelText {
  /** Decoded text with a stripped BOM and normalized line endings. */
  readonly text: string
  /** Encoding that decoded the source without replacement characters. */
  readonly encoding: TextEncoding
}

/** One chapter parsed from a plain-text source. */
export interface ParsedTextChapter {
  /** Heading line, or `正文` when the source has no recognizable headings. */
  readonly title: string
  /** Prose between this heading and the next heading. */
  readonly content: string
  /** Volume heading that contains this chapter, when the source has one. */
  readonly volume: string | null
}

/** Structured result of parsing one plain-text source. */
export interface ParsedTextBook {
  /** Encoding that decoded the source. */
  readonly encoding: TextEncoding
  /** Book title from the source header, or the file name without its extension. */
  readonly title: string
  /** Author line, or an empty string. */
  readonly author: string
  /** Introduction block, or an empty string. */
  readonly description: string
  /** Chapters in source order; `引子`/`序章` count as chapters but not numbered chapters. */
  readonly chapters: ParsedTextChapter[]
  /** Distinct volume headings in source order. */
  readonly volumes: string[]
  /** Number of `第N章` headings, excluding `引子`/`序章`. */
  readonly numberedChapterCount: number
  /** Non-fatal findings the preview should show to the author. */
  readonly warnings: string[]
}

/** One parsed plain-text source ready for the library transaction. */
export interface ImportTextBookInput {
  /** Book title shown by the library. */
  readonly title: string
  /** Author shown by the library, or an empty string. */
  readonly author: string
  /** Introduction kept on the book record, or an empty string. */
  readonly description: string
  /** Chapters in source order. */
  readonly chapters: ReadonlyArray<ParsedTextChapter>
  /** SHA-256 of the source bytes (lowercase hex), used to detect re-imports; not recomputable from `sourceText`. */
  readonly sourceHash?: string
  /** Original file name for provenance in the book record. */
  readonly sourceName?: string
  /**
   * Decoded original text exactly as `decodeNovelText` returned it. When present, `sourceHash`
   * (64 lowercase hex characters) and `sourceName` are required and an immutable origin snapshot
   * is committed in the same staging transaction. Absent means no snapshot is captured.
   */
  readonly sourceText?: string
}

const VOLUME_HEADING = /^第[0-9一二三四五六七八九十百千万零两]+集(?:[ \t\u3000]+(.*))?$/u
const CHAPTER_HEADING = /^第[0-9一二三四五六七八九十百千万零两]+章(?:[ \t\u3000]+(.*))?$/u
const PREFACE_HEADING = /^(?:引子|序章|楔子|前言|序言|尾声|后记)(?:[ \t\u3000]+(.*))?$/u
const AUTHOR_LINE = /^作者[:：][ \t\u3000]*(.*)$/u
const DESCRIPTION_LINE = /^(?:内容简介|简介|文案)[:：]?[ \t\u3000]*(.*)$/u
const MAX_HEADING_LENGTH = 120
const MAX_CHAPTERS = 5000

function trimmed(value: string): string {
  return value.replace(/^[ \t\u3000]+|[ \t\u3000]+$/gu, '')
}

function isAnyHeading(line: string): boolean {
  const value = trimmed(line)
  return value.length <= MAX_HEADING_LENGTH
    && (VOLUME_HEADING.test(value) || CHAPTER_HEADING.test(value) || PREFACE_HEADING.test(value))
}

function isTitleCandidate(value: string): boolean {
  return value.length > 0
    && value.length <= 60
    && !/[。！？!?…；;，,、]$/u.test(value)
    && !isAnyHeading(value)
}

function fileStem(fileName: string): string {
  const base = fileName.replace(/^.*[\\/]/u, '')
  const stem = base.replace(/\.[^.]+$/u, '')
  return stem.trim() === '' ? '未命名作品' : stem.trim()
}

/**
 * Decode one UTF-8 or GB18030 source without silently replacing characters.
 * @param bytes - raw file bytes.
 * @returns decoded text and the encoding that accepted every byte.
 * @throws `NovelError` when the source is UTF-16 or no supported decoder accepts it.
 */
export function decodeNovelText(bytes: Uint8Array): DecodedNovelText {
  if (bytes.length >= 2) {
    const first = bytes[0]
    const second = bytes[1]
    if ((first === 0xFF && second === 0xFE) || (first === 0xFE && second === 0xFF)) {
      throw new NovelError('INVALID_INPUT', '不支持 UTF-16 文本，请先另存为 UTF-8 再导入')
    }
  }
  const candidates: TextEncoding[] = bytes.length >= 3
    && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF
    ? ['utf-8']
    : ['utf-8', 'gb18030']
  for (const encoding of candidates) {
    try {
      const text = new TextDecoder(encoding, { fatal: true }).decode(bytes)
      return { text: text.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n'), encoding }
    } catch (_unsupported) {
      continue
    }
  }
  throw new NovelError('INVALID_INPUT', '无法识别文本编码；请另存为 UTF-8 或 GB18030 后再导入')
}

/**
 * Parse one decoded plain-text novel.
 * @param text - decoded source text.
 * @param fileName - original file name, used as the title fallback.
 * @param encoding - encoding reported by {@link decodeNovelText}.
 * @returns the title, author, description, chapters, volumes, and warnings.
 * @throws `NovelError` when the source is empty or contains no usable prose.
 */
export function parseNovelText(
  text: string,
  fileName: string,
  encoding: TextEncoding = 'utf-8',
): ParsedTextBook {
  const normalized = text.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n')
  if (normalized.includes('\u0000')) {
    throw new NovelError('INVALID_INPUT', '文本包含二进制内容，不能作为 TXT 小说导入')
  }
  const lines = normalized.split('\n')
  if (lines.every(line => trimmed(line) === '')) {
    throw new NovelError('INVALID_INPUT', 'TXT 文件为空')
  }

  const skip = new Set<number>()
  let title = ''
  let author = ''
  const descriptionLines: string[] = []
  let descriptionMode = false
  const firstHeading = lines.findIndex(line => isAnyHeading(line))
  const headerLimit = firstHeading === -1 ? lines.length : firstHeading
  const firstNonEmpty = lines.findIndex(line => trimmed(line) !== '')
  const hasHeader = firstHeading >= 0
    || lines.slice(0, Math.min(headerLimit, 40)).some((line) => {
      const value = trimmed(line)
      return AUTHOR_LINE.test(value) || DESCRIPTION_LINE.test(value)
    })

  for (let index = 0; index < headerLimit; index++) {
    const line = lines[index] ?? ''
    const value = trimmed(line)
    if (value === '') {
      if (descriptionMode) descriptionLines.push('')
      continue
    }
    const authorMatch = AUTHOR_LINE.exec(value)
    if (authorMatch !== null) {
      author = trimmed(authorMatch[1] ?? '')
      skip.add(index)
      continue
    }
    const descriptionMatch = DESCRIPTION_LINE.exec(value)
    if (descriptionMatch !== null) {
      descriptionMode = true
      skip.add(index)
      const rest = trimmed(descriptionMatch[1] ?? '')
      if (rest !== '') descriptionLines.push(rest)
      continue
    }
    if (index === firstNonEmpty && !descriptionMode && hasHeader && isTitleCandidate(value)) {
      title = value
      skip.add(index)
      continue
    }
    if (descriptionMode) {
      descriptionLines.push(value)
      skip.add(index)
    }
  }

  const volumes: string[] = []
  const chapters: ParsedTextChapter[] = []
  const warnings: string[] = []
  let numberedChapterCount = 0
  let droppedEmpty = 0
  let currentVolume: string | null = null
  let current: { title: string; volume: string | null; lines: string[] } | null = null
  const preamble: string[] = []

  const flush = (): void => {
    if (current === null) return
    const content = current.lines.join('\n').replace(/^\n+|\n+$/gu, '')
    if (trimmed(content) === '') {
      droppedEmpty++
    } else if (chapters.length >= MAX_CHAPTERS) {
      throw new NovelError('INVALID_INPUT', `章节数超过上限 ${String(MAX_CHAPTERS)}`)
    } else {
      chapters.push({ title: current.title, content, volume: current.volume })
    }
    current = null
  }

  for (let index = 0; index < lines.length; index++) {
    if (skip.has(index)) continue
    const raw = lines[index] ?? ''
    const value = trimmed(raw)
    if (value.length <= MAX_HEADING_LENGTH && VOLUME_HEADING.test(value)) {
      flush()
      currentVolume = value
      if (!volumes.includes(value)) volumes.push(value)
      continue
    }
    if (value.length <= MAX_HEADING_LENGTH && PREFACE_HEADING.test(value)) {
      flush()
      current = { title: value, volume: currentVolume, lines: [] }
      continue
    }
    if (value.length <= MAX_HEADING_LENGTH && CHAPTER_HEADING.test(value)) {
      flush()
      numberedChapterCount++
      current = { title: value, volume: currentVolume, lines: [] }
      continue
    }
    if (current !== null) {
      current.lines.push(raw.replace(/[ \t]+$/u, ''))
    } else if (trimmed(raw) !== '') {
      preamble.push(raw)
    }
  }
  flush()

  if (chapters.length === 0) {
    const body = lines.filter((_line, index) => !skip.has(index)).join('\n').replace(/^\n+|\n+$/gu, '')
    if (trimmed(body) === '') throw new NovelError('INVALID_INPUT', 'TXT 中没有可导入的正文')
    chapters.push({ title: '正文', content: body, volume: currentVolume })
    warnings.push('未识别到「第N章」标题，已把全文作为单章导入')
  } else if (preamble.length > 0) {
    const first = chapters[0]
    if (first !== undefined && PREFACE_HEADING.test(first.title)) {
      chapters[0] = { ...first, content: `${preamble.join('\n')}\n${first.content}`.trim() }
    } else {
      chapters.unshift({ title: '前言', content: preamble.join('\n'), volume: chapters[0]?.volume ?? null })
      warnings.push('首个章节标题之前还有正文，已作为「前言」保留')
    }
  }

  if (droppedEmpty > 0) warnings.push(`已跳过 ${String(droppedEmpty)} 个没有正文的标题`)
  if (title === '') title = fileStem(fileName)

  return {
    encoding,
    title: title.slice(0, 200),
    author: author.slice(0, 100),
    description: descriptionLines.join('\n').trim(),
    chapters,
    volumes,
    numberedChapterCount,
    warnings,
  }
}
