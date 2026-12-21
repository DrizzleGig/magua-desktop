/**
 * Restricted icon names available to Magua product components.
 *
 * Brand artwork (mascot, application icon, tray, and the full-colour Magua mark) is not part of this
 * monochrome registry; those assets retain their own files and are not substituted here.
 */
export const MAGUA_ICON_NAMES = [
  'arrow', 'back', 'bell', 'book', 'box', 'branch', 'chat', 'code', 'connect', 'create', 'data', 'dots',
  'down', 'edit', 'expand', 'eye', 'eyeOff', 'fan', 'files', 'flag', 'folder', 'globe', 'inbox', 'key',
  'keyboard', 'layers', 'leaf', 'lib', 'lock', 'mode', 'moon', 'more', 'music', 'next', 'novel', 'ok',
  'outline', 'pen', 'people', 'person', 'pin', 'play', 'plus', 'prev', 'quote', 'role', 'screen', 'search',
  'send', 'settings', 'sheet', 'shield', 'side', 'sliders', 'spark', 'star', 'sun', 'swatch', 'task', 'test',
  'tile', 'time', 'tune', 'undo', 'warn', 'x',
] as const

/** One icon name accepted by the Magua icon component. */
export type MaguaIconName = (typeof MAGUA_ICON_NAMES)[number]

/**
 * Check whether a runtime string names a registered Magua icon.
 * @param value - candidate icon name.
 * @returns true when the value is one of {@link MAGUA_ICON_NAMES}.
 */
export function isMaguaIconName(value: string): value is MaguaIconName {
  return (MAGUA_ICON_NAMES as readonly string[]).includes(value)
}
