/** Local narrative-person consistency hint between the persona card and the chapter prose. */
import type { NarrativePerson } from '@magua/novel-core/types'

/** Which mismatch the workbench hints at, if any. */
export type PersonaWarning = 'first-missing' | 'third-first-heavy'

const QUOTED = /「[^」]*」|“[^”]*”|"[^"]*"|『[^』]*』/gu

/**
 * Compare the author's narrative-person choice with the current prose.
 * @param person - narrative person saved on the book persona.
 * @param content - current chapter prose.
 * @returns the mismatch hint, or null when consistent or undecidable.
 */
export function personaWarning(person: NarrativePerson, content: string): PersonaWarning | null {
  const prose = content.replace(QUOTED, '')
  const firstPerson = (prose.match(/我/gu) ?? []).length
  if (person === 'first') {
    return prose.trim() !== '' && firstPerson === 0 ? 'first-missing' : null
  }
  return firstPerson >= 3 ? 'third-first-heavy' : null
}
