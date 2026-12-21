/** Editor typography preferences shared by settings and the writing surface. */

/** Supported editor font-family preset IDs. */
export const EDITOR_FONT_FAMILY_IDS = ['sans', 'serif', 'mono'] as const

/** One editor font-family preset ID. */
export type EditorFontFamilyId = (typeof EDITOR_FONT_FAMILY_IDS)[number]

/** Browser key for the workspace-local editor font-family preset. */
export const EDITOR_FONT_FAMILY_KEY = 'magua.editorFontFamily'

/** Minimal storage face needed to read the editor font-family preference. */
export interface EditorFontStorage {
  getItem(key: string): string | null
}

/**
 * Read the stored editor font-family preset without writing or migrating another value.
 * @param storage - browser storage for this renderer, or undefined outside the browser.
 * @returns a known preset ID; unknown or unreadable values fall back to `sans`.
 */
export function readEditorFontFamily(storage: EditorFontStorage | undefined): EditorFontFamilyId {
  if (storage === undefined) return 'sans'
  let value: string | null
  try {
    value = storage.getItem(EDITOR_FONT_FAMILY_KEY)
  } catch {
    return 'sans'
  }
  return EDITOR_FONT_FAMILY_IDS.includes(value as EditorFontFamilyId)
    ? value as EditorFontFamilyId
    : 'sans'
}

/**
 * Resolve a preset ID to a CSS font-family stack for the chapter editor and preview.
 * @param id - stored preset ID, possibly untrusted old browser data.
 * @returns a complete CSS font-family value.
 */
export function editorFontFamilyCss(id: string | undefined): string {
  switch (id) {
    case 'serif': return 'Georgia, "Noto Serif SC", "Songti SC", SimSun, serif'
    case 'mono': return 'ui-monospace, "Cascadia Mono", Consolas, "Liberation Mono", monospace'
    default: return 'system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif'
  }
}
