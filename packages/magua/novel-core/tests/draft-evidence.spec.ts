/** Draft provenance evidence is optional on disk, survives draft lifecycle changes, and stays bounded. */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildDraftEvidence, DRAFT_EVIDENCE_LIMITS, hashContent, NovelLibrary, type Draft, type DraftEvidence,
} from '../src/index.ts'

const roots: string[] = []

async function makeLibrary(): Promise<{ library: NovelLibrary; root: string }> {
  const root = await mkdtemp(join(tmpdir(), 'magua-draft-evidence-'))
  roots.push(root)
  return { library: await NovelLibrary.open(root), root }
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

function fullEvidence(): DraftEvidence {
  return {
    stage: 'revise',
    instruction: '保留旧门的悬念',
    model: { provider: 'openrouter', model: 'model-explicit', reasoningEffort: 'high' },
    context: {
      sectionKinds: ['constraint', 'persona', 'current', 'canon', 'summary', 'style'],
      sectionCount: 6,
      citationCount: 7,
    },
    citations: [
      { section: 'constraint', sourceKind: 'persona', sourceId: 'b1' },
      { section: 'persona', sourceKind: 'persona', sourceId: 'b1' },
      { section: 'current', sourceKind: 'current', sourceId: 'c1', revision: 3 },
      { section: 'canon', sourceKind: 'canon', sourceId: 'k1', title: '萧遥' },
      { section: 'canon', sourceKind: 'material', sourceId: 'm1', title: '旧门设定' },
      { section: 'summary', sourceKind: 'chapter', sourceId: 'm9', chapterId: 'c0', freshness: 'fresh', title: '序章' },
      { section: 'style', sourceKind: 'material', sourceId: 'v1', title: '克制文风' },
    ],
    gaps: ['budget.trimmed'],
    textTruncated: true,
  }
}

describe('draft evidence persistence', () => {
  it('keeps drafts written before evidence existed readable and applicable', async () => {
    const { library, root } = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    const directory = join(root, 'books', book.id, 'drafts')
    await mkdir(directory, { recursive: true })
    const legacy: Draft = {
      id: 'legacy-draft',
      bookId: book.id,
      chapterId: chapter.id,
      baseRevision: chapter.revision,
      content: '旧候选正文。',
      status: 'proposed',
      createdAt: '2026-01-01T00:00:00.000Z',
    }
    const path = join(directory, 'legacy-draft.json')
    await writeFile(path, `${JSON.stringify(legacy, null, 2)}\n`, 'utf8')

    const listed = await library.listDrafts(book.id, chapter.id)
    expect(listed).toEqual([legacy])
    expect('evidence' in (listed[0] ?? {})).toBe(false)
    expect(await readFile(path, 'utf8')).not.toContain('evidence')

    // A historic draft without a verified source stays readable but cannot mutate prose.
    await expect(library.applyDraft(book.id, legacy.id, chapter.id, legacy.baseRevision, legacy.content))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect((await library.readChapter(book.id, chapter.id)).content).toBe(chapter.content)
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(legacy)

    // The other historical file format stored a base hash without model evidence.
    await writeFile(path, JSON.stringify({ ...legacy, baseContentHash: hashContent(chapter.content) }), 'utf8')
    const applied = await library.applyDraft(book.id, legacy.id, chapter.id, legacy.baseRevision, legacy.content)
    expect(applied.draft).toMatchObject({ id: legacy.id, status: 'applied', appliedRevision: chapter.revision + 1 })
    expect('evidence' in applied.draft).toBe(false)
    expect(applied.chapter.content).toBe('旧候选正文。')

    const plain = await library.proposeDraft(book.id, chapter.id, {
      baseRevision: applied.chapter.revision,
      content: '不带证据的新候选。',
    })
    expect('evidence' in plain).toBe(false)
    const reopened = await NovelLibrary.open(root)
    const reloaded = (await reopened.listDrafts(book.id, chapter.id)).find(draft => draft.id === plain.id)
    expect(reloaded?.content).toBe('不带证据的新候选。')
    expect(reloaded !== undefined && 'evidence' in reloaded).toBe(false)
  })

  it('round-trips evidence through propose, list, reload, apply, and discard', async () => {
    const { library, root } = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    const evidence = fullEvidence()
    const draft = await library.proposeDraft(book.id, chapter.id, {
      content: '带证据候选。',
      baseRevision: chapter.revision,
      evidence,
    })
    expect(draft.evidence).toEqual(evidence)
    expect((await library.listDrafts(book.id, chapter.id)).map(item => item.evidence)).toEqual([evidence])

    const reopened = await NovelLibrary.open(root)
    const [relisted] = await reopened.listDrafts(book.id, chapter.id)
    expect(relisted?.evidence).toEqual(evidence)
    const applied = await reopened.applyDraft(book.id, draft.id, chapter.id, draft.baseRevision, draft.content)
    expect(applied.draft.status).toBe('applied')
    expect(applied.draft.evidence).toEqual(evidence)
    const appliedFile = JSON.parse(
      await readFile(join(root, 'books', book.id, 'drafts', `${draft.id}.json`), 'utf8'),
    ) as Draft
    expect(appliedFile.evidence).toEqual(evidence)

    const secondEvidence: DraftEvidence = {
      ...fullEvidence(),
      stage: 'draft',
      instruction: '',
      citations: [],
      context: { sectionKinds: ['constraint'], sectionCount: 1, citationCount: 0 },
      gaps: [],
      textTruncated: false,
    }
    const second = await reopened.proposeDraft(book.id, chapter.id, {
      content: '将被丢弃的候选。',
      baseRevision: applied.chapter.revision,
      evidence: secondEvidence,
    })
    const discarded = await reopened.discardDraft(book.id, second.id, chapter.id, second.baseRevision, second.content)
    expect(discarded.status).toBe('discarded')
    expect(discarded.evidence).toEqual(secondEvidence)
    const listedSecond = (await reopened.listDrafts(book.id, chapter.id)).find(item => item.id === second.id)
    expect(listedSecond?.evidence).toEqual(secondEvidence)
    expect((await reopened.readChapter(book.id, chapter.id)).content).toBe('带证据候选。')
  })

  it('caps lists and strings at storage and drops non-whitelisted fields', async () => {
    const { library, root } = await makeLibrary()
    const book = await library.createBook({ title: '长夜' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    const leakyModel = {
      provider: `p-${'长'.repeat(300)}`,
      model: `m-${'长'.repeat(300)}`,
      reasoningEffort: `e-${'长'.repeat(300)}`,
      apiKey: 'sk-should-not-persist',
    }
    const leakyCitations = Array.from({ length: 30 }, (_, index) => ({
      section: 'canon' as const,
      sourceKind: 'material' as const,
      sourceId: `src-${String(index)}`,
      title: `题${'长'.repeat(200)}`,
      matchTerms: [`私有匹配词${String(index)}`],
      snippet: '私有引用正文',
    }))
    const evidence: DraftEvidence = {
      stage: 'revise',
      instruction: `指令${'要'.repeat(800)}`,
      model: leakyModel,
      context: { sectionKinds: ['constraint', 'canon', 'memory'], sectionCount: 3, citationCount: 30 },
      citations: leakyCitations,
      gaps: Array.from({ length: 25 }, (_, index) => `gap-${String(index)}-${'缺'.repeat(300)}`),
      textTruncated: true,
    }

    const draft = await library.proposeDraft(book.id, chapter.id, {
      content: '候选。',
      baseRevision: chapter.revision,
      evidence,
    })
    const stored = draft.evidence
    expect(stored).toBeDefined()
    if (stored === undefined) throw new Error('expected stored evidence')
    expect(stored.instruction).toHaveLength(DRAFT_EVIDENCE_LIMITS.instructionChars)
    expect(stored.instruction.endsWith('…')).toBe(true)
    expect(stored.instructionTruncated).toBe(true)
    expect(stored.model.provider).toHaveLength(DRAFT_EVIDENCE_LIMITS.routeChars)
    expect(stored.model.model).toHaveLength(DRAFT_EVIDENCE_LIMITS.routeChars)
    expect(stored.model.reasoningEffort).toHaveLength(DRAFT_EVIDENCE_LIMITS.routeChars)
    expect(stored.citations).toHaveLength(DRAFT_EVIDENCE_LIMITS.citations)
    expect(stored.citationsTruncated).toBe(true)
    expect(stored.gaps).toHaveLength(DRAFT_EVIDENCE_LIMITS.gaps)
    expect(stored.gapsTruncated).toBe(true)
    expect(stored.context).toEqual({ sectionKinds: ['constraint', 'canon', 'memory'], sectionCount: 3, citationCount: 30 })
    expect(stored.textTruncated).toBe(true)
    for (const citation of stored.citations) {
      expect(citation.title).toHaveLength(DRAFT_EVIDENCE_LIMITS.titleChars)
      expect(citation.title?.endsWith('…')).toBe(true)
      expect(Object.keys(citation).sort()).toEqual(['section', 'sourceId', 'sourceKind', 'title'])
    }
    for (const gap of stored.gaps) expect(gap.length).toBeLessThanOrEqual(DRAFT_EVIDENCE_LIMITS.gapChars)

    const raw = await readFile(join(root, 'books', book.id, 'drafts', `${draft.id}.json`), 'utf8')
    expect(raw).not.toContain('matchTerms')
    expect(raw).not.toContain('私有匹配词')
    expect(raw).not.toContain('私有引用正文')
    expect(raw).not.toContain('apiKey')
    expect(raw).not.toContain('sk-should-not-persist')
    const reopened = await NovelLibrary.open(root)
    const [relisted] = await reopened.listDrafts(book.id, chapter.id)
    expect(relisted?.evidence).toEqual(stored)
  })
})

describe('buildDraftEvidence', () => {
  it('freezes actual model and context values while dropping fields outside the whitelist', () => {
    const evidence = buildDraftEvidence({
      stage: 'revise',
      instruction: '保持悬念',
      model: { provider: 'openrouter', model: 'model-explicit', reasoningEffort: 'high' },
      context: {
        sectionKinds: ['constraint', 'canon', 'summary'],
        citations: [
          { section: 'canon', sourceKind: 'canon', sourceId: 'k1', matchTerms: ['萧遥'] },
          { section: 'summary', sourceKind: 'chapter', sourceId: 'm9', chapterId: 'c0', freshness: 'stale' },
        ],
        gaps: ['summary.stale:c0'],
        textTruncated: true,
        titles: new Map([['canon:k1', '萧遥'], ['chapter:c0', '序章']]),
      },
    })
    expect(evidence).toEqual({
      stage: 'revise',
      instruction: '保持悬念',
      model: { provider: 'openrouter', model: 'model-explicit', reasoningEffort: 'high' },
      context: { sectionKinds: ['constraint', 'canon', 'summary'], sectionCount: 3, citationCount: 2 },
      citations: [
        { section: 'canon', sourceKind: 'canon', sourceId: 'k1', title: '萧遥' },
        { section: 'summary', sourceKind: 'chapter', sourceId: 'm9', chapterId: 'c0', freshness: 'stale', title: '序章' },
      ],
      gaps: ['summary.stale:c0'],
      textTruncated: true,
    })
    expect('matchTerms' in (evidence.citations[0] ?? {})).toBe(false)
    expect('citationsTruncated' in evidence).toBe(false)
    expect('gapsTruncated' in evidence).toBe(false)
    expect('instructionTruncated' in evidence).toBe(false)
  })

  it('keeps draft evidence through backup and restore and rejects malformed evidence in a backup', async () => {
    const { library, root } = await makeLibrary()
    const book = await library.createBook({ title: '备份证据' })
    const chapter = await library.createChapter(book.id, { title: '第一章' })
    const evidence = fullEvidence()
    await library.proposeDraft(book.id, chapter.id, {
      content: '带证据的候选。', baseRevision: chapter.revision, evidence,
    })
    const backup = await library.createBackup({ includeDrafts: true })
    const target = join(root, 'restore-evidence')
    await library.restoreBackup(backup.name, target, { bookIndexes: [1] })
    const restored = await NovelLibrary.open(target)
    const restoredBook = (await restored.listBooks())[0]
    const [restoredDraft] = await restored.listDrafts(restoredBook?.id ?? '')
    expect(restoredDraft?.evidence).toEqual(evidence)

    const backupPath = join(root, 'backups', backup.name)
    const parsed = JSON.parse(await readFile(backupPath, 'utf8')) as {
      books: Array<{ chapters: Array<{ drafts?: Array<Record<string, unknown>> }> }>
    }
    const backupDraft = parsed.books[0]?.chapters[0]?.drafts?.[0]
    expect(backupDraft?.evidence).toEqual(evidence)
    if (backupDraft === undefined) throw new Error('missing backup draft')
    backupDraft.evidence = { ...evidence, stage: 'unknown' }
    await writeFile(backupPath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8')
    await expect(library.restoreBackup(backup.name, join(root, 'restore-broken'))).rejects.toThrow()
  })
})
