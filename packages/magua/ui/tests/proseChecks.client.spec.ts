import { describe, expect, it } from 'vitest'
import { checkProse } from '../src/client/proseChecks.ts'

describe('checkProse', () => {
  it('accepts clean Chinese prose', () => {
    expect(checkProse('第一段。\n\n第二段。\n')).toEqual([])
  })

  it('reports repeated punctuation and trailing spaces', () => {
    const issues = checkProse('他说。。\n她笑了  ')
    expect(issues.map(issue => issue.rule)).toEqual(['repeatedPunctuation', 'trailingSpaces'])
    expect(issues[0]?.line).toBe(1)
    expect(issues[1]?.line).toBe(2)
  })

  it('reports half-width punctuation inside Chinese text', () => {
    const issues = checkProse('他说,你好。')
    expect(issues.some(issue => issue.rule === 'asciiPunctuation')).toBe(true)
  })

  it('does not flag English punctuation without CJK text', () => {
    expect(checkProse('Hello, world.')).toEqual([])
  })

  it('reports a run of blank lines once', () => {
    const issues = checkProse('第一段。\n\n\n第二段。')
    expect(issues.filter(issue => issue.rule === 'emptyLines')).toHaveLength(1)
  })

  it('reports unbalanced Chinese quotes', () => {
    const issues = checkProse('他说：“走吧。')
    expect(issues.some(issue => issue.rule === 'unbalancedQuotes')).toBe(true)
  })

  it('reports paragraphs over the long-paragraph threshold', () => {
    const issues = checkProse('字'.repeat(501))
    expect(issues.some(issue => issue.rule === 'longParagraph')).toBe(true)
  })
})
