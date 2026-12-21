/** Append a roster character to the free-text chapter focus without duplicating it. */

/**
 * Add one character name to a focus string with a primary/secondary marker.
 * @param focus - current focus text.
 * @param name - character name to add.
 * @param primary - whether the character is a primary focus.
 * @returns the updated focus text; unchanged when the name is blank or already present.
 */
export function appendFocusCharacter(focus: string, name: string, primary: boolean): string {
  const term = name.trim()
  if (term === '') return focus
  const entries = focus
    .split(/[，,、]/u)
    .map(entry => entry.trim())
    .filter(entry => entry !== '')
  const names = entries.map(entry => entry.replace(/^(主|次)\s*[:：]\s*/u, '').trim())
  if (names.includes(term)) return focus
  const marked = `${primary ? '主' : '次'}:${term}`
  return entries.length === 0 ? marked : `${entries.join('，')}，${marked}`
}
