import { describe, expect, it } from 'vitest'
import { parseReviewFindings } from '../src/review-result.ts'

describe('parseReviewFindings', () => {
  it('extracts a valid JSON block surrounded by prose', () => {
    const reply = [
      '下面是审校结果。',
      '{"summary":"节奏偏慢","issues":[{"problem":"重复","evidence":"七封信","suggestion":"删一次"}]}',
      '以上。',
    ].join('\n')
    expect(parseReviewFindings(reply)).toEqual({
      summary: '节奏偏慢',
      issues: [{ problem: '重复', evidence: '七封信', suggestion: '删一次' }],
    })
  })

  it('rejects malformed, oversized, or incomplete findings', () => {
    expect(parseReviewFindings('没有问题')).toBeUndefined()
    expect(parseReviewFindings('{bad')).toBeUndefined()
    expect(parseReviewFindings('{"summary":"x","issues":[{"problem":"p"}]}')).toBeUndefined()
    expect(parseReviewFindings('{"summary":"","issues":[]}')).toBeUndefined()
    expect(parseReviewFindings(JSON.stringify({
      summary: 'x',
      issues: Array.from({ length: 9 }, () => ({ problem: 'p', evidence: 'e', suggestion: 's' })),
    }))).toBeUndefined()
  })
})
