/** Browser-local Magua preferences that affect shell chrome. */

/** Whether the author opted into the DSH advanced tool entries. */
export const ADVANCED_TOOLS_KEY = 'magua.advancedTools'

/** Whether the workbench saves the chapter after a typing pause. */
export const AUTOSAVE_KEY = 'magua.autosave'

/** @returns whether the author opted into the DSH advanced tool entries. */
export function advancedToolsEnabled(): boolean {
  return typeof localStorage !== 'undefined' && localStorage.getItem(ADVANCED_TOOLS_KEY) === '1'
}

/** Apply the current option to the document root for shell CSS. */
export function reflectAdvancedTools(): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.maguaAdvanced = advancedToolsEnabled() ? 'on' : 'off'
}

/**
 * Persist the advanced-tools option and apply it immediately.
 * @param enabled - whether the DSH terminal, browser, and files entry should be reachable.
 */
export function setAdvancedTools(enabled: boolean): void {
  if (typeof localStorage !== 'undefined') localStorage.setItem(ADVANCED_TOOLS_KEY, enabled ? '1' : '0')
  reflectAdvancedTools()
}

/** @returns whether the workbench should autosave; enabled unless explicitly turned off. */
export function autosaveEnabled(): boolean {
  return typeof localStorage === 'undefined' || localStorage.getItem(AUTOSAVE_KEY) !== '0'
}

/**
 * Persist the autosave option.
 * @param enabled - whether a typing pause should save the chapter.
 */
export function setAutosave(enabled: boolean): void {
  if (typeof localStorage !== 'undefined') localStorage.setItem(AUTOSAVE_KEY, enabled ? '1' : '0')
}

/** How many deleted chapters one book's trash keeps; default 10, range 1–50. */
export const TRASH_KEEP_KEY = 'magua.trashKeep'

/**
 * @returns the configured per-book trash retention, clamped to 1–50.
 */
export function trashKeep(): number {
  if (typeof localStorage === 'undefined') return 10
  const value = Number.parseInt(localStorage.getItem(TRASH_KEEP_KEY) ?? '', 10)
  if (!Number.isFinite(value) || value < 1 || value > 50) return 10
  return value
}

/**
 * Persist the per-book trash retention.
 * @param keep - entries to keep, clamped to 1–50.
 */
export function setTrashKeep(keep: number): void {
  const value = Math.min(50, Math.max(1, Math.round(keep)))
  if (typeof localStorage !== 'undefined') localStorage.setItem(TRASH_KEEP_KEY, String(value))
}
/** How many backups the library keeps automatically; 0 keeps every backup. */
export const BACKUP_KEEP_KEY = 'magua.backupKeep'

/** @returns the configured automatic backup retention, 0–100; 0 keeps every backup. */
export function backupKeep(): number {
  if (typeof localStorage === 'undefined') return 0
  const value = Number.parseInt(localStorage.getItem(BACKUP_KEEP_KEY) ?? '', 10)
  if (!Number.isFinite(value) || value < 0 || value > 100) return 0
  return value
}

/**
 * Persist the automatic backup retention.
 * @param keep - newest backups to keep, clamped to 0–100; 0 keeps every backup.
 */
export function setBackupKeep(keep: number): void {
  const value = Math.min(100, Math.max(0, Math.round(keep)))
  if (typeof localStorage !== 'undefined') localStorage.setItem(BACKUP_KEEP_KEY, String(value))
}
/** Per-book trash age limit in days; 0 keeps every trashed chapter by age. */
export const TRASH_MAX_AGE_KEY = 'magua.trashMaxAge'

/** @returns the configured trash age limit in days, 0–3650; 0 disables age pruning. */
export function trashMaxAge(): number {
  if (typeof localStorage === 'undefined') return 0
  const value = Number.parseInt(localStorage.getItem(TRASH_MAX_AGE_KEY) ?? '', 10)
  if (!Number.isFinite(value) || value < 0 || value > 3650) return 0
  return value
}

/**
 * Persist the trash age limit.
 * @param days - days to keep, clamped to 0–3650; 0 disables age pruning.
 */
export function setTrashMaxAge(days: number): void {
  const value = Math.min(3650, Math.max(0, Math.round(days)))
  if (typeof localStorage !== 'undefined') localStorage.setItem(TRASH_MAX_AGE_KEY, String(value))
}
