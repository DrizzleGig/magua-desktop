import { describe, expect, it } from 'vitest'
import { analyzeStyle } from '../src/client/styleProfile.ts'

describe('style profile', () => {
  it('counts characters, sentences, paragraphs, and quoted dialogue', () => {
    const profile = analyzeStyle('“你来了。”她说。\n\n雨停了。')
    expect(profile.chars).toBe(13)
    expect(profile.sentences).toBe(3)
    expect(profile.paragraphs).toBe(2)
    expect(profile.dialogueRatio).toBeGreaterThan(0)
  })

  it('reports zero for an empty sample', () => {
    expect(analyzeStyle('   ')).toMatchObject({ chars: 0, sentences: 0, averageSentence: 0, dialogueRatio: 0 })
  })

  it('writes a summary with sentence and punctuation counts', () => {
    const profile = analyzeStyle('你好。再见！')
    expect(profile.summary).toContain('样章统计')
    expect(profile.summary).toContain('标点')
    expect(profile.period).toBe(1)
    expect(profile.exclamation).toBe(1)
  })
})
