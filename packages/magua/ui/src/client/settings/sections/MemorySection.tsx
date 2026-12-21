/** Settings › read-only memory state from the active workspace's real stores. */
import type { Material } from '@magua/novel-core/types'
import { loadCharacters, loadMessages, loadRelationshipNotes } from '../../characters.ts'
import type { MaguaWorkspaceMode } from '../../onboarding/state.ts'
import type { zh } from '../../locales.ts'
import css from '../../SettingsPage.module.css'

/** Props for the read-only memory state. */
export interface MemorySectionProps {
  readonly t: (key: keyof typeof zh, params?: Record<string, string>) => string
  readonly mode: MaguaWorkspaceMode | null
  readonly materials: readonly Material[]
  readonly loading: boolean
  readonly error: string | null
}

function preview(text: string): string {
  const compact = text.replace(/\s+/gu, ' ').trim()
  return compact.length > 140 ? `${compact.slice(0, 140)}…` : compact
}

/**
 * Show the active workspace's real memory sources without editing them.
 * @param props - current mode, materials from the library, and the read state.
 * @returns the memory overview and empty/loading/error states.
 */
export function MemorySection(props: MemorySectionProps) {
  const { t, mode, materials, loading, error } = props
  const memoryMaterials = materials.filter(item => item.kind === 'memory')
  const canonMaterials = materials.filter(item => item.kind === 'canon')
  const roleplay = mode === 'roleplay' && typeof localStorage !== 'undefined'
  const characters = roleplay ? loadCharacters(localStorage) : []
  const names = new Map(characters.map(character => [character.id, character.name]))
  const confirmed = roleplay ? loadMessages(localStorage).filter(message => message.pinned === true) : []
  const notes = roleplay ? loadRelationshipNotes(localStorage) : {}
  const relationships = Object.entries(notes).flatMap(([characterId, branches]) =>
    Object.entries(branches).map(([branchId, note]) => ({
      key: `${characterId}:${branchId}`,
      name: names.get(characterId) ?? characterId,
      branchId,
      text: note.text,
    })),
  )
  const empty = memoryMaterials.length === 0 && canonMaterials.length === 0
    && confirmed.length === 0 && relationships.length === 0
  return (
    <section className={css.memoryState} aria-label={t('settings.memory.state')}>
      <p className={css.note}>{t('settings.memory.sourceNote')}</p>
      {loading && <p className={css.muted} role="status">{t('settings.memory.loading')}</p>}
      {error !== null && (
        <p className={css.errorText} role="alert">{t('settings.memory.loadFailed', { message: error })}</p>
      )}
      {!loading && error === null && empty && <p className={css.note}>{t('settings.memory.empty')}</p>}
      {memoryMaterials.length > 0 && (
        <div className={css.memoryGroup}>
          <h3 className={css.sectionTitle}>{`${t('materials.tab.memory')} · ${memoryMaterials.length}`}</h3>
          <ul className={css.memoryList}>
            {memoryMaterials.map(item => (
              <li key={item.id}>
                <span className={css.memoryTitle}>{item.title}</span>
                <span className={css.memoryExcerpt}>{preview(item.body)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {canonMaterials.length > 0 && (
        <div className={css.memoryGroup}>
          <h3 className={css.sectionTitle}>{`${t('materials.tab.canon')} · ${canonMaterials.length}`}</h3>
          <ul className={css.memoryList}>
            {canonMaterials.map(item => (
              <li key={item.id}>
                <span className={css.memoryTitle}>{item.title}</span>
                <span className={css.memoryExcerpt}>{preview(item.body)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {confirmed.length > 0 && (
        <div className={css.memoryGroup}>
          <h3 className={css.sectionTitle}>{`${t('roleplay.confirmedMemory')} · ${confirmed.length}`}</h3>
          <ul className={css.memoryList}>
            {confirmed.map(message => (
              <li key={message.id}>
                <span className={css.memoryTitle}>{names.get(message.characterId) ?? message.characterId}</span>
                <span className={css.memoryExcerpt}>{preview(message.text)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {relationships.length > 0 && (
        <div className={css.memoryGroup}>
          <h3 className={css.sectionTitle}>{`${t('roleplay.relationshipMemory')} · ${relationships.length}`}</h3>
          <ul className={css.memoryList}>
            {relationships.map(note => (
              <li key={note.key}>
                <span className={css.memoryTitle}>
                  {note.branchId === 'main' ? note.name : `${note.name} · ${note.branchId}`}
                </span>
                <span className={css.memoryExcerpt}>{preview(note.text)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
