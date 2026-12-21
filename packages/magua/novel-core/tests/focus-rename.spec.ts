import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelLibrary } from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<NovelLibrary> {
  const root = await mkdtemp(join(tmpdir(), 'magua-focus-rename-'))
  roots.push(root)
  return NovelLibrary.open(root)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('renameFocusTerm', () => {
  it('renames exact focus terms across books and keeps weights and other terms', async () => {
    const library = await makeLibrary()
    const first = await library.createBook({ title: '长夜' })
    const firstChapter = await library.createChapter(first.id, { title: '第一章' })
    const secondChapter = await library.createChapter(first.id, { title: '第二章' })
    await library.setContextOverrides(first.id, firstChapter.id, { focus: '主:陈默，次:断桩' })
    await library.setContextOverrides(first.id, secondChapter.id, { focus: '陈默' })
    const second = await library.createBook({ title: '断桩' })
    const otherChapter = await library.createChapter(second.id, { title: '第一章' })
    await library.setContextOverrides(second.id, otherChapter.id, { focus: '主:陈默' })
    const third = await library.createBook({ title: '旁支' })
    const thirdChapter = await library.createChapter(third.id, { title: '第一章' })
    await library.setContextOverrides(third.id, thirdChapter.id, { focus: '主:陈默师父' })

    const result = await library.renameFocusTerm('陈默', '陈默师父')
    expect(result.chapters).toBe(3)
    expect([...result.books].sort()).toEqual([first.id, second.id].sort())
    expect((await library.getContextOverrides(first.id, firstChapter.id)).focus).toBe('主:陈默师父，次:断桩')
    expect((await library.getContextOverrides(first.id, secondChapter.id)).focus).toBe('陈默师父')
    expect((await library.getContextOverrides(second.id, otherChapter.id)).focus).toBe('主:陈默师父')
    expect((await library.getContextOverrides(third.id, thirdChapter.id)).focus).toBe('主:陈默师父')

    const removed = await library.renameFocusTerm('陈默师父', null)
    expect(removed.chapters).toBe(4)
    expect([...removed.books].sort()).toEqual([first.id, second.id, third.id].sort())
    expect((await library.getContextOverrides(first.id, firstChapter.id)).focus).toBe('次:断桩')
    expect((await library.getContextOverrides(first.id, secondChapter.id)).focus).toBeUndefined()
    expect((await library.getContextOverrides(second.id, otherChapter.id)).focus).toBeUndefined()
    expect((await library.getContextOverrides(third.id, thirdChapter.id)).focus).toBeUndefined()
  })

  it('counts books and chapters using an exact focus term', async () => {
    const library = await makeLibrary()
    const first = await library.createBook({ title: '长夜' })
    const firstChapter = await library.createChapter(first.id, { title: '第一章' })
    const secondChapter = await library.createChapter(first.id, { title: '第二章' })
    await library.setContextOverrides(first.id, firstChapter.id, { focus: '主:陈默，次:断桩' })
    await library.setContextOverrides(first.id, secondChapter.id, { focus: '陈默' })
    const second = await library.createBook({ title: '断桩' })
    const thirdChapter = await library.createChapter(second.id, { title: '第一章' })
    await library.setContextOverrides(second.id, thirdChapter.id, { focus: '陈默师父' })

    expect(await library.focusTermUsage('陈默')).toEqual({ books: 1, chapters: 2 })
    expect(await library.focusTermUsage('陈默师父')).toEqual({ books: 1, chapters: 1 })
    expect(await library.focusTermUsage(' missing ')).toEqual({ books: 0, chapters: 0 })
    await expect(library.focusTermUsage('  ')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('rejects empty names without touching chapters', async () => {
    const library = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    await library.setContextOverrides(book.id, chapter.id, { focus: '主:陈默' })
    await expect(library.renameFocusTerm('  ', '甲')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(library.renameFocusTerm('陈默', ' ')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect((await library.getContextOverrides(book.id, chapter.id)).focus).toBe('主:陈默')
  })
})
