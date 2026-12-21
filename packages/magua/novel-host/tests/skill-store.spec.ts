import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LocalSkillStore } from '../src/skill-store.ts'

let root: string
let source: string

async function skill(directory: string, name: string, description = '测试 Skill'): Promise<void> {
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\n\n正文\n`, 'utf8')
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'magua-skill-store-'))
  source = await mkdtemp(join(tmpdir(), 'magua-skill-src-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
  await rm(source, { recursive: true, force: true })
})

describe('LocalSkillStore', () => {
  it('installs, disables, enables, removes, and restores a skill', async () => {
    await skill(source, 'chapter-voice')
    const store = new LocalSkillStore(join(root, 'skills'))
    const installed = await store.install(source)
    expect(installed.skill.name).toBe('chapter-voice')
    expect(installed.skill.enabled).toBe(true)
    expect(installed.backupId).toBeUndefined()

    const disabled = await store.setEnabled('chapter-voice', false)
    expect(disabled.enabled).toBe(false)
    expect((await store.list()).find(item => item.name === 'chapter-voice')?.enabled).toBe(false)

    const enabled = await store.setEnabled('chapter-voice', true)
    expect(enabled.enabled).toBe(true)

    const removed = await store.remove('chapter-voice')
    expect((await store.list()).some(item => item.name === 'chapter-voice')).toBe(false)
    expect((await store.listTrash())[0]?.id).toBe(removed.id)

    const restored = await store.restore(removed.id)
    expect(restored.name).toBe('chapter-voice')
    expect(await readFile(join(restored.path, 'SKILL.md'), 'utf8')).toContain('chapter-voice')
  })

  it('backs up a replacement and rolls it back', async () => {
    await skill(source, 'chapter-voice', '旧描述')
    const store = new LocalSkillStore(join(root, 'skills'))
    await store.install(source)
    await skill(source, 'chapter-voice', '新描述')
    const replacement = await store.install(source)
    expect(replacement.backupId).toBeDefined()
    expect((await store.list()).find(item => item.name === 'chapter-voice')?.description).toBe('新描述')

    const rolled = await store.rollback(replacement.backupId ?? '')
    expect(rolled.description).toBe('旧描述')
  })

  it('keeps the displaced version visible in trash after a rollback', async () => {
    await skill(source, 'chapter-voice', '旧描述')
    const store = new LocalSkillStore(join(root, 'skills'))
    await store.install(source)
    await skill(source, 'chapter-voice', '新描述')
    const replacement = await store.install(source)
    await store.rollback(replacement.backupId ?? '')
    const trash = await store.listTrash()
    expect(trash.some(entry => entry.name === 'chapter-voice')).toBe(true)
    expect(trash.find(entry => entry.name === 'chapter-voice')?.id).toContain('~chapter-voice')
  })

  it('rolls back a replacement of a disabled skill into the disabled directory without duplicates', async () => {
    await skill(source, 'chapter-voice', '旧描述')
    const store = new LocalSkillStore(join(root, 'skills'))
    await store.install(source)
    await store.setEnabled('chapter-voice', false)
    await skill(source, 'chapter-voice', '新描述')
    const replacement = await store.install(source)
    expect(replacement.backupId).toContain('disabled')

    const rolled = await store.rollback(replacement.backupId ?? '')
    expect(rolled.description).toBe('旧描述')
    expect(rolled.enabled).toBe(false)
    const listed = (await store.list()).filter(item => item.name === 'chapter-voice')
    expect(listed).toHaveLength(1)
    expect(listed[0]?.enabled).toBe(false)
    expect(listed[0]?.description).toBe('旧描述')
    expect((await store.listTrash()).some(entry => entry.name === 'chapter-voice')).toBe(true)
  })

  it('rejects a missing backup on rollback', async () => {
    const store = new LocalSkillStore(join(root, 'skills'))
    await expect(store.rollback('not-a-backup')).rejects.toThrow(/无效/u)
    await expect(store.rollback('2020~chapter-voice~enabled')).rejects.toThrow(/备份不存在/u)
    await expect(store.rollback('2020~chapter-voice~disabled')).rejects.toThrow(/备份不存在/u)
  })

  it('lists persisted rollback backups with their original enabled state', async () => {
    await skill(source, 'chapter-voice', '旧描述')
    const storeRoot = join(root, 'skills')
    const first = new LocalSkillStore(storeRoot)
    await first.install(source)
    await first.setEnabled('chapter-voice', false)
    await skill(source, 'chapter-voice', '新描述')
    const replacement = await first.install(source)

    const reopened = new LocalSkillStore(storeRoot)
    const backups = await reopened.listBackups()
    expect(backups).toHaveLength(1)
    expect(backups[0]).toMatchObject({
      id: replacement.backupId,
      name: 'chapter-voice',
      previousEnabled: false,
    })
    expect(new Date(backups[0]!.createdAt).toISOString()).toBe(backups[0]!.createdAt)
    const rolled = await reopened.rollback(backups[0]!.id)
    expect(rolled.description).toBe('旧描述')
    expect(rolled.enabled).toBe(false)
    expect(await reopened.listBackups()).toEqual([])
  })

  it('rejects invalid names and missing frontmatter', async () => {
    const store = new LocalSkillStore(join(root, 'skills'))
    await skill(source, 'Not A Skill')
    await expect(store.install(source)).rejects.toThrow(/kebab-case/u)
    await writeFile(join(source, 'SKILL.md'), 'no frontmatter\n', 'utf8')
    await expect(store.install(source)).rejects.toThrow(/frontmatter/u)
  })

  it('inspects a skill without changing the store and reports sorted file sizes', async () => {
    await skill(source, 'chapter-voice')
    await writeFile(join(source, 'notes.md'), '一二三', 'utf8')
    const store = new LocalSkillStore(join(root, 'skills'))
    const inspected = await store.inspect(source)
    expect(inspected.name).toBe('chapter-voice')
    expect(inspected.files?.map(file => file.path)).toEqual(['SKILL.md', 'notes.md'])
    expect(inspected.files?.find(file => file.path === 'notes.md')?.bytes).toBe(Buffer.byteLength('一二三', 'utf8'))
    expect(inspected.files?.every(file => /^[0-9a-f]{64}$/u.test(file.sha256 ?? ''))).toBe(true)
    expect(inspected.totalBytes).toBe((inspected.files ?? []).reduce((total, file) => total + file.bytes, 0))
    expect(await store.list()).toEqual([])
  })

  it('rejects traversal ids', async () => {
    const store = new LocalSkillStore(join(root, 'skills'))
    await expect(store.restore('../outside')).rejects.toThrow(/无效/u)
    await expect(store.rollback('../outside')).rejects.toThrow(/无效/u)
  })
})
