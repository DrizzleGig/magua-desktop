/** Deterministic local prose checks that never call a model. */

/** One rule the local checker reports. */
export type ProseRule =
  | 'emptyLines'
  | 'unbalancedQuotes'
  | 'repeatedPunctuation'
  | 'asciiPunctuation'
  | 'longParagraph'
  | 'trailingSpaces'

/** One issue found in the chapter prose. */
export interface ProseIssue {
  rule: ProseRule
  /** 1-based line number the issue starts on. */
  line: number
  /** Short display excerpt, empty for structural issues. */
  excerpt: string
}

const CJK = /[\u3400-\u9fff\uf900-\ufaff]/u
const ASCII_PUNCTUATION = /[,.;:!?]/
const REPEATED_PUNCTUATION = /[。，！？；、]{2,}/u
const TRAILING_WHITESPACE = /[ \t]+$/u
const LONG_PARAGRAPH = 500

const QUOTE_PAIRS = [
  ['“', '”'],
  ['「', '」'],
  ['『', '』'],
] as const

/** Build a short, codepoint-safe excerpt for one line. */
function excerpt(line: string): string {
  const trimmed = line.trim()
  const chars = [...trimmed]
  return chars.length > 40 ? `${chars.slice(0, 40).join('')}…` : trimmed
}

/** Count one quote character in the prose. */
function countCharacter(text: string, character: string): number {
  let count = 0
  for (const char of text) if (char === character) count += 1
  return count
}

/**
 * Run deterministic prose checks over one chapter.
 * @param content - chapter prose.
 * @returns issues in reading order; an empty array means no rule fired.
 */
export function checkProse(content: string): ProseIssue[] {
  const issues: ProseIssue[] = []
  const lines = content.split('\n')
  let blankRun = 0
  for (const [index, line] of lines.entries()) {
    const lineNumber = index + 1
    if (line.trim() === '') {
      blankRun += 1
      if (blankRun >= 2) issues.push({ rule: 'emptyLines', line: lineNumber, excerpt: '' })
      continue
    }
    blankRun = 0
    if (TRAILING_WHITESPACE.test(line)) issues.push({ rule: 'trailingSpaces', line: lineNumber, excerpt: excerpt(line) })
    if (REPEATED_PUNCTUATION.test(line)) issues.push({ rule: 'repeatedPunctuation', line: lineNumber, excerpt: excerpt(line) })
    if (CJK.test(line) && ASCII_PUNCTUATION.test(line)) {
      issues.push({ rule: 'asciiPunctuation', line: lineNumber, excerpt: excerpt(line) })
    }
    if ([...line].length > LONG_PARAGRAPH) issues.push({ rule: 'longParagraph', line: lineNumber, excerpt: excerpt(line) })
  }
  for (const [open, close] of QUOTE_PAIRS) {
    if (countCharacter(content, open) !== countCharacter(content, close)) {
      issues.push({ rule: 'unbalancedQuotes', line: 1, excerpt: `${open}${close}` })
    }
  }
  return issues
}
