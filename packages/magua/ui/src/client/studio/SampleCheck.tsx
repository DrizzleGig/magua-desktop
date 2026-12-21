/** A read-only test with an explicit, local source and a fixed rule. */
import { useRef, useState } from 'react'
import type { zh } from '../locales.ts'
import tokens from '../design/magua-tokens.module.css'
import { checkLines, type LineReport } from './sample-rule.ts'
import css from './Studio.module.css'

/**
 * Scan an ephemeral text copy. Only the report enters the view.
 * @param props - the current project sample and locale.
 * @returns Source selection, conditions and matching excerpts.
 */
export function SampleCheck(props: { sample: string; t: (id: keyof typeof zh) => string }) {
  const { t, sample } = props
  const picker = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File>()
  const [term, setTerm] = useState('')
  const [skip, setSkip] = useState(true)
  const [expected, setExpected] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [report, setReport] = useState<{ sample: string; result: LineReport }>()
  const clear = () => { setReport(undefined); setError(false) }
  const run = async () => {
    if (busy || !term.trim() || (!file && !sample)) return
    clear()
    setBusy(true)
    try {
      if (file && (!/\.(txt|md)$/i.test(file.name) || file.size > 12 * 1024 * 1024)) {
        setError(true)
        return
      }
      const text = file ? new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()) : sample
      setReport({ sample, result: checkLines(text, term.trim(), skip) })
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  const result = file || report?.sample === sample ? report?.result : undefined
  return (
    <section className={`${tokens.scope} ${css.check}`}>
      <b>{t('studio.test')}</b>
      <small>{t('studio.testHint')}</small>
      <div className={css.buttons}>
        <button type="button" aria-pressed={!file} disabled={busy} onClick={() => {
          setFile(undefined)
          if (picker.current) picker.current.value = ''
          clear()
        }}>{t('studio.sample')}</button>
        <button type="button" aria-pressed={!!file} disabled={busy} onClick={() => picker.current?.click()}>{t('studio.pick')}</button>
        <input hidden ref={picker} type="file" accept=".txt,.md" disabled={busy}
          onChange={e => { setFile(e.target.files?.[0]); clear() }} />
      </div>
      {file && <small>{file.name}</small>}
      <div className={css.conditions}>
        <input type="text" aria-label={t('studio.term')} maxLength={120} value={term}
          disabled={busy} placeholder={t('studio.term')} onChange={e => { setTerm(e.target.value); clear() }} />
        <input type="number" aria-label={t('studio.expected')} min={0} value={expected}
          placeholder={t('studio.expected')} onChange={e => setExpected(e.target.value)} />
      </div>
      <label><input type="checkbox" checked={skip} disabled={busy}
        onChange={e => { setSkip(e.target.checked); clear() }} /> {t('studio.skip')}</label>
      <button type="button" disabled={busy || !term.trim() || (!file && !sample)}
        onClick={() => { void run() }}>{t('studio.test')}{busy && '…'}</button>
      {error && <p role="alert">{t('studio.readError')}</p>}
      {result && <div role="status">
        <b>{t('studio.hit')} {result.hits}{expected !== '' && (
          <span>{Number(expected) === result.hits ? ' = ' : ' ≠ '}{t('studio.expected')} {expected}</span>
        )}</b>
        {result.examples.map(example => <p key={example}>{example}</p>)}
      </div>}
    </section>
  )
}
