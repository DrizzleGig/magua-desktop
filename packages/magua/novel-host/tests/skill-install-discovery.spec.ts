/** T12: an installed local skill is discoverable by the DSH skill registry, survives restart, and rolls back. */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry from '../../../skill/skill/src/index.ts'
import * as SkillFileSystem from '../../../skill/skill-filesystem/src/index.ts'
import { LocalSkillStore } from '../src/skill-store.ts'

const homes: string[] = []

afterEach(async () => {
  await Promise.all(homes.splice(0).map(home => rm(home, { recursive: true, force: true })))
})

async function writeSource(source: string, body: string, description: string): Promise<void> {
  await mkdir(source, { recursive: true })
  await writeFile(
    join(source, 'SKILL.md'),
    `---\nname: magua-install-probe\ndescription: ${description}\nversion: 1.0.0\n---\n\n${body}\n`,
    'utf8',
  )
}

/** Boot a fresh skill registry + filesystem provider over the same DSH home. */
async function bootRegistry(home: string): Promise<{ ctx: Context; dispose: () => Promise<void> }> {
  const ctx = new Context()
  const registry = await ctx.plugin(SkillRegistry)
  const provider = await ctx.plugin(SkillFileSystem, {
    dshHome: join(home, '.dsh'), agentsHome: join(home, '.agents'), watch: false,
  })
  return {
    ctx,
    dispose: async () => {
      await provider.dispose()
      await registry.dispose()
    },
  }
}

describe('local skill install discovery', () => {
  it('keeps an installed skill discoverable across a fresh registry and restores the previous version after rollback', async () => {
    const home = await mkdtemp(join(tmpdir(), 'magua-skill-load-'))
    homes.push(home)
    const store = new LocalSkillStore(join(home, '.dsh', 'skills'))
    const source = join(home, 'source-skill')
    await writeSource(source, '第一版正文。', '第一版说明')
    const first = await store.install(source)
    expect(first.skill.name).toBe('magua-install-probe')

    const firstBoot = await bootRegistry(home)
    try {
      const listed = await firstBoot.ctx.skills.list()
      expect(listed.map(skill => skill.name)).toContain('magua-install-probe')
      expect(listed.find(skill => skill.name === 'magua-install-probe')?.description).toBe('第一版说明')
      expect(listed.find(skill => skill.name === 'magua-install-probe')?.source).toBe('user-dsh')
      expect((await firstBoot.ctx.skills.get('magua-install-probe'))?.content).toContain('第一版正文。')
    } finally {
      await firstBoot.dispose()
    }

    // A brand-new Context/registry over the same DSH home must still discover the installed skill.
    const restarted = await bootRegistry(home)
    try {
      const listed = await restarted.ctx.skills.list()
      expect(listed.map(skill => skill.name)).toContain('magua-install-probe')
      expect(listed.find(skill => skill.name === 'magua-install-probe')?.description).toBe('第一版说明')
      expect((await restarted.ctx.skills.get('magua-install-probe'))?.content).toContain('第一版正文。')

      await writeSource(source, '第二版正文。', '第二版说明')
      const upgraded = await store.install(source)
      expect(upgraded.backupId).toBeDefined()
      expect((await restarted.ctx.skills.get('magua-install-probe'))?.content).toContain('第二版正文。')

      const rolled = await store.rollback(upgraded.backupId ?? '')
      expect(rolled.name).toBe('magua-install-probe')
      expect((await restarted.ctx.skills.get('magua-install-probe'))?.content).toContain('第一版正文。')
    } finally {
      await restarted.dispose()
    }

    const afterRollback = await bootRegistry(home)
    try {
      expect((await afterRollback.ctx.skills.get('magua-install-probe'))?.content).toContain('第一版正文。')
    } finally {
      await afterRollback.dispose()
    }
  })
})
