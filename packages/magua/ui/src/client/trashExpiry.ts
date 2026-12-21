/**
 * Expiry helpers for the chapter trash.
 * @param deletedAt - ISO timestamp recorded when the chapter was deleted.
 * @param days - configured age limit in days; 0 or negative disables expiry.
 * @returns the local date the entry expires on, or null when it never expires by age.
 */
export function trashExpiryDate(deletedAt: string, days: number): Date | null {
  if (!Number.isFinite(days) || days <= 0) return null
  const at = Date.parse(deletedAt)
  if (Number.isNaN(at)) return null
  return new Date(at + days * 86_400_000)
}

/**
 * Format the trash expiry as a stable local YYYY-MM-DD label.
 * @param deletedAt - ISO timestamp recorded when the chapter was deleted.
 * @param days - configured age limit in days; 0 or negative disables expiry.
 * @returns the label, or null when the entry never expires by age.
 */
export function trashExpiryLabel(deletedAt: string, days: number): string | null {
  const date = trashExpiryDate(deletedAt, days)
  if (date === null) return null
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
