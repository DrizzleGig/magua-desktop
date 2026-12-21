/** Scene discussion and reviewable file suggestions. A proposal can never replace prose. */
import { useState } from 'react'
import type { ModelSelection } from '@magua/api-novel/types'
import { MaguaIcon } from '../design/MaguaIcon.tsx'
import { ModelChoice, type ModelChoiceProps } from './ModelChoice.tsx'
import tokens from '../design/magua-tokens.module.css'
import css from './Studio.module.css'

interface Turn {
  readonly question: string
  readonly answer: string
  readonly proposal: boolean
  readonly base: string
  readonly edition: number
}

interface ConversationProps extends ModelChoiceProps {
  readonly label: string
  readonly text: string
  readonly busy: boolean
  readonly mode: 'novel' | 'fanfic' | 'creative'
  readonly layout?: 'cover' | 'writer' | 'fanfic' | 'project'
  readonly edition?: number
  /** Read only a deliberate selection from the active chapter. */
  excerpt?(): string
  /** The existing chapter session owns saving and proposing. */
  generate?(stage: 'draft' | 'revise', instruction: string, selection?: ModelSelection): void
  /** Only a project editor receives this operation. */
  applyFile?(value: string): void
  readonly openAgent?: (() => void) | undefined
}

type Action = 'discuss' | 'draft' | 'revise' | 'change'

/**
 * Ask for advice about the current text or request an existing chapter proposal.
 * @param props - one editor's explicit scope and actions.
 * @returns Conversation controls, last exchange and pending changes.
 */
export function StudioConversation(props: ConversationProps) {
  const { t, actions, mode, label, text, edition = 0 } = props
  const [question, setQuestion] = useState('')
  const [action, setAction] = useState<Action>('discuss')
  const [last, setLast] = useState<Turn>()
  const [include, setInclude] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [error, setError] = useState('')
  const [clip, setClip] = useState<{ source: string; excerpt: string }>()
  const project = mode === 'creative'
  const generating = action === 'draft' || action === 'revise'
  const clipped = !generating && clip !== undefined
  const source = clipped ? clip.excerpt : text
  const outdated = clipped && clip.source !== text
  const previous = include && last && !clipped && !generating ? JSON.stringify([last.question, last.answer]) : ''
  const busy = waiting || props.busy
  const stale = last && (last.base !== text || last.edition !== edition)
  const submit = async () => {
    if (busy || (!question.trim() && !generating)) return
    setError('')
    if (action === 'draft' || action === 'revise') {
      props.generate?.(action, question, props.value ?? props.inherited)
      return
    }
    if (outdated) { setError(t('studio.stale')); return }
    if (source.length > 12000 || previous.length > 6000) {
      setError(t('studio.long'))
      return
    }
    setWaiting(true)
    const selection = props.value ?? props.inherited
    try {
      const answer = await actions.consult({
        label, text: source, previous, question,
        kind: project ? (action === 'change' ? 'change' : 'explain') : mode,
        ...(selection && { modelSelection: selection }),
      })
      setLast({ question, answer, base: text, edition, proposal: project && action === 'change' })
      setQuestion('')
      setInclude(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setWaiting(false)
    }
  }
  const choices: Action[] = project ? ['discuss', 'change'] : ['discuss', 'draft', 'revise']
  return (
    <section className={`${tokens.scope} ${css.conversation}`} data-view={props.layout} aria-label={t(project ? 'studio.code' : 'nav.conversation')}>
      <header className={css.agent}>
        <i aria-hidden="true" />
        <b>{props.layout === 'cover' ? 'Magua' : t(project ? 'studio.code' : mode === 'fanfic' ? 'nav.conversation' : 'studio.discuss')}</b>
        {props.layout === 'cover' && <span>{label}</span>}
        {props.openAgent && <button type="button" className={css.agentLink} title={t('studio.more')}
          onClick={props.openAgent}><MaguaIcon name="chat" size={16} />{t('studio.more')}</button>}
      </header>
      {!last && (props.layout === 'project' || props.layout === 'writer') && (
        <div className={css.hint}>
          <strong>{project ? label : t('desk.alongside')}</strong>
          <p>{t(project ? 'desk.buildHint' : 'desk.authorHint')}</p>
        </div>
      )}
      {last && <div className={css.exchange} aria-live="polite">
        <p className={css.question}>{last.question}</p>
        {last.proposal
          ? <>
              <details><summary>{t('studio.review')} · {label}</summary><pre>{last.base}</pre></details>
              <pre>{last.answer}</pre>
              {stale && <p role="status">{t('studio.stale')}</p>}
              <button type="button" disabled={busy || stale || !props.applyFile} onClick={() => {
                if (stale || busy || !props.applyFile) return
                props.applyFile(last.answer)
                setLast({ ...last, proposal: false })
              }}>{t('studio.adopt')}</button>
            </>
          : <p>{last.answer}</p>}
        <button type="button" disabled={busy} onClick={() => { setLast(undefined); setInclude(false) }}>{t('studio.again')}</button>
      </div>}
      <div className={css.buttons} data-actions="">
        {choices.map(id => <button type="button" key={id} disabled={busy} aria-pressed={action === id}
          onClick={() => setAction(id)}>{t(id === 'discuss' ? 'studio.note' : `studio.${id}`)}</button>)}
      </div>
      {!project && !generating && !question && (
        <div className={css.buttons} data-readers="">
          <small>{t('studio.readers')}</small>
          <button type="button" disabled={busy} onClick={() => setQuestion(t('studio.plotPrompt'))}>{t('studio.plot')}</button>
          <button type="button" disabled={busy} onClick={() => setQuestion(t('studio.personPrompt'))}>{t('studio.person')}</button>
        </div>
      )}
      <form className={css.compose} onSubmit={e => { e.preventDefault(); void submit() }}>
        <textarea value={question} maxLength={2000} disabled={waiting} rows={3}
          aria-label={t(project ? 'studio.code' : 'nav.conversation')}
          placeholder={t(project ? 'studio.prompt' : 'studio.intent')}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void submit()
            }
          }}
          onChange={e => setQuestion(e.target.value)} />
        <div className={css.composeTools}>
          <ModelChoice t={t} actions={actions} useWorkspaces={props.useWorkspaces} value={props.value}
            inherited={props.inherited} onChange={props.onChange} />
          <button type="submit" disabled={busy || outdated || (!question.trim() && !generating)} aria-label={t('studio.send')}>
            <MaguaIcon name="send" size={17} />
          </button>
        </div>
      </form>
      <div className={css.buttons} data-scope="">
        <small>{t('studio.source')} · {generating ? t('studio.generationScope') : label + ' · ' + source.length}</small>
        {props.excerpt && (clipped || props.layout !== 'cover') && !generating && <button type="button" disabled={busy} aria-pressed={clipped}
          onClick={() => {
            setError('')
            if (clipped) { setClip(undefined); return }
            const excerpt = props.excerpt?.()
            if (!excerpt?.trim()) { setError(t('studio.selectHint')); return }
            setClip({ source: text, excerpt })
            setInclude(false)
          }}>{t('studio.selection')}</button>}
      </div>
      {clipped && <details><summary>{source.slice(0, 26)}{source.length > 26 && '…'}</summary><p>{source}</p></details>}
      {outdated && <p role="status">{t('studio.stale')}</p>}
      {last && !generating && !clipped && <label><input type="checkbox" checked={include} disabled={waiting}
        onChange={e => setInclude(e.target.checked)} /> {t('studio.context')}</label>}
      {waiting && <span role="status">{t('studio.sending')}</span>}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
