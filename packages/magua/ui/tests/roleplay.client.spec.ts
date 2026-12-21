import { describe, expect, it } from 'vitest'
import type { CharacterMessage } from '../src/client/characters.ts'
import {
  branchMessages, branchesOfThread, editMessageText, setMessagePinned, threadMessages,
} from '../src/client/characters.ts'
import { affinityScore, emotionOf, isActionLine, latestEmotion, memoryEntries } from '../src/client/roleplay.ts'

function message(id: string, role: 'author' | 'character', text: string, extra: Partial<CharacterMessage> = {}): CharacterMessage {
  return { id, characterId: 'ch1', role, text, createdAt: '2026-12-10T00:00:00.000Z', ...extra }
}

describe('role-play derived signals', () => {
  it('centers affinity on 50 and moves with dialogue words', () => {
    expect(affinityScore([])).toBe(50)
    expect(affinityScore([message('m1', 'author', '谢谢你，我很开心')])).toBeGreaterThan(50)
    expect(affinityScore([message('m2', 'character', '滚，我讨厌你')])).toBeLessThan(50)
    expect(affinityScore(Array.from({ length: 40 }, (_, index) => message(`p${String(index)}`, 'author', '谢谢喜欢')))).toBe(100)
    expect(affinityScore(Array.from({ length: 40 }, (_, index) => message(`n${String(index)}`, 'author', '讨厌滚')))).toBe(0)
  })

  it('classifies emotion by the first matching bucket and reads the latest character line', () => {
    expect(emotionOf('我恨你')).toBe('angry')
    expect(emotionOf('我很难过')).toBe('sad')
    expect(emotionOf('哈哈，开心')).toBe('happy')
    expect(emotionOf('今日无事')).toBe('calm')
    expect(latestEmotion([
      message('a1', 'character', '开心'),
      message('a2', 'author', '生气'),
    ])).toBe('happy')
    expect(latestEmotion([])).toBe('calm')
  })

  it('detects action lines by leading parentheses or asterisk', () => {
    expect(isActionLine('（她推门进来）')).toBe(true)
    expect(isActionLine('(walks in)')).toBe(true)
    expect(isActionLine('*sighs*')).toBe(true)
    expect(isActionLine('你来了。')).toBe(false)
  })

  it('puts pinned lines first and then the longest recent character lines', () => {
    const pinned = message('p1', 'author', '记住这句话', { pinned: true })
    const short = message('c1', 'character', '嗯')
    const long = message('c2', 'character', '这是一段很长很长的角色台词')
    const entries = memoryEntries([short, long, pinned], 3)
    expect(entries.map(item => item.id)).toEqual(['p1', 'c2', 'c1'])
  })
})

describe('character message edits, pins, and branches', () => {
  it('keeps the previous text when editing', () => {
    const original = message('m1', 'character', '旧台词')
    const edited = editMessageText([original], 'm1', '新台词')
    expect(edited[0]?.text).toBe('新台词')
    expect(edited[0]?.history).toEqual(['旧台词'])
    const again = editMessageText(edited, 'm1', '更新台词')
    expect(again[0]?.history).toEqual(['新台词', '旧台词'])
  })

  it('toggles pins without touching text', () => {
    const pinned = setMessagePinned([message('m1', 'author', '台词')], 'm1', true)
    expect(pinned[0]?.pinned).toBe(true)
    expect(setMessagePinned(pinned, 'm1', false)[0]?.pinned).toBe(false)
    expect(pinned[0]?.text).toBe('台词')
  })

  it('copies a thread into a new branch and keeps branches apart', () => {
    const messages = [
      message('m1', 'author', '开场'),
      message('m2', 'character', '回应'),
      message('m3', 'author', '别的线', { branchId: 'branch-a' }),
    ]
    const branched = branchMessages(messages, 'ch1', 'branch-b')
    expect(branched).toHaveLength(5)
    expect(threadMessages(branched, 'ch1', 'branch-b').map(item => item.text)).toEqual(['开场', '回应'])
    expect(threadMessages(branched, 'ch1', 'main').map(item => item.text)).toEqual(['开场', '回应'])
    expect(threadMessages(branched, 'ch1', 'branch-a').map(item => item.text)).toEqual(['别的线'])
    expect(branchesOfThread(branched, 'ch1')).toEqual(['main', 'branch-a', 'branch-b'])
  })

  it('keeps scene ids when editing a reply and copying a branch', () => {
    const original = message('m1', 'character', '旧台词', {
      branchId: 'branch-a',
      sceneId: 'scene-a',
      pinned: true,
    })
    const edited = editMessageText([original], 'm1', '新台词')[0]
    expect(edited).toMatchObject({
      text: '新台词',
      branchId: 'branch-a',
      sceneId: 'scene-a',
      pinned: true,
      history: ['旧台词'],
    })

    const messages = [
      message('a1', 'author', '主场景开场'),
      message('a2', 'author', '场景A开场', { sceneId: 'scene-a' }),
      message('c1', 'character', '场景A回复', { sceneId: 'scene-a' }),
      message('b1', 'author', '别的线', { branchId: 'branch-a', sceneId: 'scene-b' }),
    ]
    const branched = branchMessages(messages, 'ch1', 'branch-b')
    const copies = threadMessages(branched, 'ch1', 'branch-b')
    expect(copies.map(item => [item.text, item.sceneId])).toEqual([
      ['主场景开场', undefined],
      ['场景A开场', 'scene-a'],
      ['场景A回复', 'scene-a'],
    ])
    expect(copies.map(item => item.branchId)).toEqual(['branch-b', 'branch-b', 'branch-b'])
    expect(copies.map(item => item.id)).not.toEqual(['a1', 'a2', 'c1'])
    expect(threadMessages(branched, 'ch1', 'main').map(item => item.text)).toEqual(['主场景开场', '场景A开场', '场景A回复'])
    expect(threadMessages(branched, 'ch1', 'branch-a')[0]?.sceneId).toBe('scene-b')
  })
})
