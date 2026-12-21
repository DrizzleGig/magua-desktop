import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { compareSkillVersions, loadSkillCatalog, parseSkillCatalog, reconcileSkillCatalog, verifySkillHash } from '../src/skill-catalog.ts'

const valid = {
  schemaVersion: 1,
  generatedAt: '2026-12-11T00:00:00.000Z',
  entries: [{
    id: 'chapter-voice', name: 'chapter-voice', description: '保持叙述口吻', version: '1.0.0',
    url: 'https://skills.example.test/chapter-voice.zip',
    sha256: 'a'.repeat(64),
  }],
}

describe('parseSkillCatalog', () => {
  it('accepts one valid entry and an empty catalog', () => {
    expect(parseSkillCatalog(valid).entries).toHaveLength(1)
    expect(parseSkillCatalog({ ...valid, entries: [] }).entries).toEqual([])
  })

  it('rejects unknown versions, duplicate names, and non-HTTPS URLs', () => {
    expect(() => parseSkillCatalog({ ...valid, schemaVersion: 2 })).toThrow(/版本/u)
    expect(() => parseSkillCatalog({ ...valid, entries: [valid.entries[0], valid.entries[0]] })).toThrow(/重复/u)
    expect(() => parseSkillCatalog({
      ...valid,
      entries: [{ ...valid.entries[0], url: 'http://skills.example.test/a.zip' }],
    })).toThrow(/HTTPS/u)
  })
})

describe('verifySkillHash', () => {
  it('matches lowercase SHA-256 and rejects malformed hashes', () => {
    const bytes = new TextEncoder().encode('skill bytes')
    const hash = createHash('sha256').update(bytes).digest('hex')
    expect(verifySkillHash(bytes, hash)).toBe(true)
    expect(verifySkillHash(bytes, 'b'.repeat(64))).toBe(false)
    expect(verifySkillHash(bytes, 'not-a-hash')).toBe(false)
  })
})

describe('compareSkillVersions', () => {
  it('orders release and prerelease versions', () => {
    expect(compareSkillVersions('1.0.0', '1.0.1')).toBeLessThan(0)
    expect(compareSkillVersions('2.0.0', '1.9.9')).toBeGreaterThan(0)
    expect(compareSkillVersions('1.0.0-beta.2', '1.0.0-beta.10')).toBeLessThan(0)
    expect(compareSkillVersions('1.0.0-beta', '1.0.0')).toBeLessThan(0)
    expect(compareSkillVersions('1.0.0', '1.0.0')).toBe(0)
    expect(() => compareSkillVersions('x', '1.0.0')).toThrow(/semver/u)
  })
})

describe('reconcileSkillCatalog', () => {
  it('classifies current, outdated, local-ahead, missing, local-only, and unknown', () => {
    const rows = reconcileSkillCatalog(
      [
        { name: 'chapter-voice', version: '1.0.0' },
        { name: 'outdated', version: '0.9.0' },
        { name: 'ahead', version: '2.0.0' },
        { name: 'local-only', version: '1.0.0' },
        { name: 'unknown' },
      ],
      [
        { ...valid.entries[0]!, name: 'chapter-voice', version: '1.0.0' },
        { ...valid.entries[0]!, name: 'outdated', version: '1.0.0' },
        { ...valid.entries[0]!, name: 'ahead', version: '1.0.0' },
        { ...valid.entries[0]!, name: 'not-installed', version: '1.0.0' },
        { ...valid.entries[0]!, name: 'unknown', version: '1.0.0' },
      ],
    )
    expect(rows.find(row => row.name === 'chapter-voice')?.status).toBe('current')
    expect(rows.find(row => row.name === 'outdated')?.status).toBe('outdated')
    expect(rows.find(row => row.name === 'ahead')?.status).toBe('local-ahead')
    expect(rows.find(row => row.name === 'not-installed')?.status).toBe('not-installed')
    expect(rows.find(row => row.name === 'local-only')?.status).toBe('local-only')
    expect(rows.find(row => row.name === 'unknown')?.status).toBe('unknown')
  })
})

describe('loadSkillCatalog', () => {
  it('fetches, validates, and reports the exact host', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify(valid), { status: 200 }))
    const snapshot = await loadSkillCatalog('https://skills.example.test/index.json', fetcher)
    expect(snapshot.host).toBe('skills.example.test')
    expect(snapshot.catalog.entries[0]?.name).toBe('chapter-voice')
  })

  it('rejects http, HTTP errors, and oversized bodies', async () => {
    await expect(loadSkillCatalog('http://skills.example.test/index.json')).rejects.toThrow(/HTTPS/u)
    const notFound = vi.fn(async () => new Response('no', { status: 404 }))
    await expect(loadSkillCatalog('https://skills.example.test/index.json', notFound)).rejects.toThrow(/HTTP 404/u)
    const oversized = vi.fn(async () => new Response('{}', {
      status: 200,
      headers: { 'content-length': String(2 * 1024 * 1024) },
    }))
    await expect(loadSkillCatalog('https://skills.example.test/index.json', oversized)).rejects.toThrow(/1MB/u)
  })
})
