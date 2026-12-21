/** Command palette filtering for keyboard-driven workbench actions. */

/** One command shown in the palette. */
export interface PaletteCommand {
  readonly id: string
  readonly label: string
  readonly keywords?: readonly string[]
}

/**
 * Filter commands by a case-insensitive query over labels and keywords.
 * @param commands - commands in display order.
 * @param query - author input.
 * @returns matching commands; all commands when the query is blank.
 */
export function filterPaletteCommands<T extends PaletteCommand>(
  commands: readonly T[],
  query: string,
): T[] {
  const needle = query.trim().toLocaleLowerCase()
  if (needle === '') return [...commands]
  return commands.filter(command => command.label.toLocaleLowerCase().includes(needle)
    || (command.keywords ?? []).some(keyword => keyword.toLocaleLowerCase().includes(needle)))
}

/**
 * Map an Alt+1..9 keydown to a visible command index.
 * @param event - keydown fields.
 * @param count - number of visible commands.
 * @returns the zero-based index, or null when the chord is not a shortcut.
 */
export function paletteShortcutIndex(
  event: { readonly altKey: boolean; readonly key: string },
  count: number,
): number | null {
  if (!event.altKey || !/^[1-9]$/u.test(event.key)) return null
  const index = Number(event.key) - 1
  return index < count ? index : null
}
