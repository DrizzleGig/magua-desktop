// @vitest-environment jsdom
/** Fan-fiction author exceptions: inline reasons, retry-safe drafts, and revocation. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CanonException, CanonIssue } from '@magua/api-novel/types'
import type { CanonEntry } from '@magua/novel-core/types'
import { FanficAssistantPanel, type FanficAssistantPanelProps } from '../src/client/writing/FanficAssistantPanel.tsx'
import { zh } from '../src/client/locales.ts'

const character: CanonEntry = {
  id: 'e1',
  bookId: 'b1',
  kind: 'entity',
  name: '陈默',
  detail: '主角',
  constraints: '不主动伤人',
  createdAt: '2026-01-01T00:00:00.000Z',
}

const issue: CanonIssue = {
  kind: 'state-conflict',
  severity: 'warning',
  entryId: 'e1',
  entryName: '陈默',
  message: '陈默违背了不伤人的约束',
  evidence: '陈默挥刀伤及同伴。',
  chapterId: 'c1',
  chapterTitle: '第一章',
  chapterOrder: 1,
}

const exception: CanonException = {
  id: 'canon-exception.v1:test',
  branchId: 'main',
  entryId: 'e1',
  entryName: '陈默',
  issueKind: 'state-conflict',
  chapterId: 'c1',
  evidenceHash: 'evidence-hash',
  issueFingerprint: 'issue-fingerprint',
  chapterRevision: 1,
  decision: 'allow',
  reason: '这个分支里陈默已经离开宗门',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  revision: 1,
}

const t = (key: keyof typeof zh): string => zh[key]

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('FanficAssistantPanel canon exceptions', () => {
  it('requires a reason and sends the trimmed warning and reason', async () => {
    const onDecideException = vi.fn(async () => true)
    render(
      <FanficAssistantPanel
        t={t}
        checkDisabled={false}
        canonChecking={false}
        ooc={[{ entry: character, warnings: [issue] }]}
        oocCount={1}
        exempted={[]}
        branches={['main']}
        branchId="main"
        branchLabel={zh['fanfic.exceptionBranchMain']}
        characters={[character]}
        timeline={[]}
        query=""
        hits={[]}
        issueKindLabel={kind => kind}
        onCheckCanon={() => {}}
        onBranchChange={() => {}}
        onDecideException={onDecideException}
        onRevokeException={async () => true}
        onQueryChange={() => {}}
      />,
    )
    fireEvent.click(screen.getByText(issue.message))
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionAllow'] }))
    const reason = screen.getByLabelText(zh['fanfic.exceptionReason']) as HTMLTextAreaElement
    const confirm = screen.getByRole('button', { name: zh['fanfic.exceptionConfirm'] }) as HTMLButtonElement
    expect(confirm.disabled).toBe(true)
    fireEvent.change(reason, { target: { value: '   ' } })
    expect(confirm.disabled).toBe(true)
    fireEvent.change(reason, { target: { value: ' 这个分支里陈默已经离开宗门 ' } })
    expect(confirm.disabled).toBe(false)
    fireEvent.click(confirm)

    await waitFor(() => {
      expect(onDecideException).toHaveBeenCalledWith(issue, '这个分支里陈默已经离开宗门', 'allow')
    })
    await waitFor(() => {
      expect(screen.queryByLabelText(zh['fanfic.exceptionReason'])).toBeNull()
    })
  })

  it('keeps the draft and reason when allowing fails', async () => {
    const onDecideException = vi.fn(async () => false)
    render(
      <FanficAssistantPanel
        t={t}
        checkDisabled={false}
        canonChecking={false}
        ooc={[{ entry: character, warnings: [issue] }]}
        oocCount={1}
        exempted={[]}
        branches={['main']}
        branchId="main"
        branchLabel={zh['fanfic.exceptionBranchMain']}
        characters={[character]}
        timeline={[]}
        query=""
        hits={[]}
        issueKindLabel={kind => kind}
        onCheckCanon={() => {}}
        onBranchChange={() => {}}
        onDecideException={onDecideException}
        onRevokeException={async () => true}
        onQueryChange={() => {}}
      />,
    )
    fireEvent.click(screen.getByText(issue.message))
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionAllow'] }))
    const reason = screen.getByLabelText(zh['fanfic.exceptionReason']) as HTMLTextAreaElement
    fireEvent.change(reason, { target: { value: '保留这段理由' } })
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionConfirm'] }))

    await waitFor(() => { expect(onDecideException).toHaveBeenCalledTimes(1) })
    expect(reason.value).toBe('保留这段理由')
    expect(screen.getByText(issue.message)).toBeTruthy()
    expect((screen.getByRole('button', { name: zh['fanfic.exceptionConfirm'] }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('shows the applied exception and revokes it by record id', async () => {
    const onRevokeException = vi.fn(async () => true)
    render(
      <FanficAssistantPanel
        t={t}
        checkDisabled={false}
        canonChecking={false}
        ooc={[]}
        oocCount={0}
        exempted={[{ issue, exception }]}
        branches={['main']}
        branchId="main"
        branchLabel={zh['fanfic.exceptionBranchMain']}
        characters={[character]}
        timeline={[]}
        query=""
        hits={[]}
        issueKindLabel={kind => kind}
        onCheckCanon={() => {}}
        onBranchChange={() => {}}
        onDecideException={async () => true}
        onRevokeException={onRevokeException}
        onQueryChange={() => {}}
      />,
    )
    expect(screen.getByText(zh['fanfic.exceptionListTitle'])).toBeTruthy()
    expect(screen.getByText(issue.message)).toBeTruthy()
    expect(screen.getByText(`${zh['fanfic.exceptionReason']}：${exception.reason}`)).toBeTruthy()
    expect(screen.getByText(new RegExp(`· ${zh['fanfic.exceptionBranchMain']}`))).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionRevoke'] }))

    await waitFor(() => { expect(onRevokeException).toHaveBeenCalledWith(exception.id) })
  })

  it('keeps the exception visible when revocation fails', async () => {
    const onRevokeException = vi.fn(async () => false)
    render(
      <FanficAssistantPanel
        t={t}
        checkDisabled={false}
        canonChecking={false}
        ooc={[]}
        oocCount={0}
        exempted={[{ issue, exception }]}
        branches={['main']}
        branchId="main"
        branchLabel={zh['fanfic.exceptionBranchMain']}
        characters={[character]}
        timeline={[]}
        query=""
        hits={[]}
        issueKindLabel={kind => kind}
        onCheckCanon={() => {}}
        onBranchChange={() => {}}
        onDecideException={async () => true}
        onRevokeException={onRevokeException}
        onQueryChange={() => {}}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionRevoke'] }))

    await waitFor(() => { expect(onRevokeException).toHaveBeenCalledTimes(1) })
    expect(screen.getByText(zh['fanfic.exceptionListTitle'])).toBeTruthy()
    expect(screen.getByText(issue.message)).toBeTruthy()
    expect((screen.getByRole('button', { name: zh['fanfic.exceptionRevoke'] }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('lists an unmatched exception separately and can revoke it', async () => {
    const onRevokeException = vi.fn(async () => true)
    const stale: CanonException = {
      ...exception,
      id: 'canon-exception.v1:restored',
      chapterId: 'old-chapter-id',
      issueFingerprint: 'old-fingerprint',
    }
    render(
      <FanficAssistantPanel
        t={t}
        checkDisabled={false}
        canonChecking={false}
        ooc={[]}
        oocCount={0}
        exempted={[]}
        unmatched={[stale]}
        branches={['main']}
        branchId="main"
        branchLabel={zh['fanfic.exceptionBranchMain']}
        characters={[character]}
        timeline={[]}
        query=""
        hits={[]}
        issueKindLabel={kind => kind}
        onCheckCanon={() => {}}
        onBranchChange={() => {}}
        onDecideException={async () => true}
        onRevokeException={onRevokeException}
        onQueryChange={() => {}}
      />,
    )

    expect(screen.getByText(`${zh['fanfic.exceptionUnmatchedTitle']} (1)`)).toBeTruthy()
    expect(screen.getByText(zh['fanfic.exceptionUnmatchedHint'])).toBeTruthy()
    expect(screen.getByText(`${zh['fanfic.exceptionReason']}：${stale.reason}`)).toBeTruthy()
    expect(screen.queryByText(zh['fanfic.exceptionListTitle'])).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionRevoke'] }))
    await waitFor(() => { expect(onRevokeException).toHaveBeenCalledWith(stale.id) })
  })

  it('records an intentional deviation with the author reason', async () => {
    const onDecideException = vi.fn(async () => true)
    render(<FanficAssistantPanel
      {...panelProps({
        ooc: [{ entry: character, warnings: [issue] }], oocCount: 1, onDecideException,
      })}
    />)
    fireEvent.click(screen.getByText(issue.message))
    fireEvent.click(screen.getByRole('button', { name: zh['fanfic.exceptionDeviation'] }))
    const reason = screen.getByLabelText(zh['fanfic.exceptionReason']) as HTMLTextAreaElement
    fireEvent.change(reason, { target: { value: '这条线故意让陈默违反约束' } })
    const confirm = screen.getByRole('button', { name: zh['fanfic.exceptionDeviationConfirm'] }) as HTMLButtonElement
    expect(confirm.disabled).toBe(false)
    fireEvent.click(confirm)
    await waitFor(() => {
      expect(onDecideException).toHaveBeenCalledWith(issue, '这条线故意让陈默违反约束', 'deviation')
    })
    await waitFor(() => { expect(screen.queryByLabelText(zh['fanfic.exceptionReason'])).toBeNull() })
  })

  it('shows the recorded decision on applied and pending-review entries', () => {
    const deviation: CanonException = { ...exception, decision: 'deviation', reason: '有意偏离的理由' }
    const stale: CanonException = {
      ...deviation, id: 'canon-exception.v1:stale', issueFingerprint: 'old-fingerprint',
    }
    render(<FanficAssistantPanel
      {...panelProps({ exempted: [{ issue, exception: deviation }], unmatched: [stale], oocCount: 0 })}
    />)
    expect(screen.getAllByText(new RegExp(zh['fanfic.exceptionDecisionDeviation'], 'u')).length)
      .toBeGreaterThanOrEqual(2)
    expect(screen.getByText(`${zh['fanfic.exceptionUnmatchedTitle']} (1)`)).toBeTruthy()
  })
})

function panelProps(overrides: Partial<FanficAssistantPanelProps> = {}): FanficAssistantPanelProps {
  return {
    t,
    checkDisabled: false,
    canonChecking: false,
    ooc: [],
    oocCount: 0,
    exempted: [],
    branches: ['main'],
    branchId: 'main',
    branchLabel: zh['fanfic.exceptionBranchMain'],
    characters: [character],
    timeline: [],
    query: '',
    hits: [],
    issueKindLabel: kind => kind,
    onCheckCanon: () => {},
    onBranchChange: () => {},
    onDecideException: async () => true,
    onRevokeException: async () => true,
    onQueryChange: () => {},
    ...overrides,
  }
}

describe('FanficAssistantPanel branch selector', () => {
  it('offers every available branch and reports the chosen id', () => {
    const onBranchChange = vi.fn()
    render(<FanficAssistantPanel
      {...panelProps({ branches: ['main', 'if线', 'side'], branchId: 'main', onBranchChange })}
    />)
    const select = screen.getByRole('combobox', { name: zh['fanfic.branchSelect'] }) as HTMLSelectElement
    expect(select.value).toBe('main')
    expect([...select.options].map(option => option.value)).toEqual(['main', 'if线', 'side'])
    expect(select.options[0]?.textContent).toBe(zh['fanfic.exceptionBranchMain'])
    expect(select.options[1]?.textContent).toBe('if线')
    expect(screen.getByText(zh['fanfic.branchSharedManuscript'])).toBeTruthy()

    fireEvent.change(select, { target: { value: 'if线' } })
    expect(onBranchChange).toHaveBeenCalledWith('if线')
  })

  it('does not offer a local-only branch creation path beside the real branch workbench', () => {
    render(<FanficAssistantPanel {...panelProps({ branches: ['main', 'if线'] })} />)
    expect(screen.queryByLabelText(zh['fanfic.branchNameLabel'])).toBeNull()
    expect(screen.queryByRole('button', { name: zh['fanfic.branchCreate'] })).toBeNull()
  })
})
