/** Global interface density preference. */

/** Browser key for the interface density preference. */
export const INTERFACE_DENSITY_KEY = 'magua.interfaceDensity'

/** Window event announcing an interface density write. */
export const INTERFACE_DENSITY_CHANGED_EVENT = 'magua:interface-density-changed'

/** Root attribute consumed by the compact surface rules. */
export const INTERFACE_DENSITY_ATTRIBUTE = 'data-magua-density'

/** Allowed interface density choices. */
export const INTERFACE_DENSITY_IDS = ['comfortable', 'compact'] as const

/** Stored interface density choice. */
export type InterfaceDensity = (typeof INTERFACE_DENSITY_IDS)[number]

/** Minimal storage face for the interface density preference. */
export interface InterfaceDensityStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Minimal root element face for the density attribute. */
export interface InterfaceDensityRoot {
  setAttribute(name: string, value: string): void
}

/**
 * Read the stored density without writing another value.
 * @param storage - browser storage for this renderer, or undefined outside the browser.
 * @returns a known density; missing, corrupt, or unreadable values fall back to `comfortable`.
 */
export function readInterfaceDensity(storage: Pick<InterfaceDensityStorage, 'getItem'> | undefined): InterfaceDensity {
  if (storage === undefined) return 'comfortable'
  let value: string | null
  try {
    value = storage.getItem(INTERFACE_DENSITY_KEY)
  } catch {
    return 'comfortable'
  }
  return value === 'comfortable' || value === 'compact' ? value : 'comfortable'
}

/**
 * Persist an interface density only after reading the exact value back.
 * @param storage - browser storage for this renderer.
 * @param value - density selected by the author.
 * @returns whether the exact value was read back from storage.
 */
export function writeInterfaceDensity(
  storage: InterfaceDensityStorage | undefined,
  value: InterfaceDensity,
): boolean {
  if (storage === undefined) return false
  try {
    storage.setItem(INTERFACE_DENSITY_KEY, value)
    return storage.getItem(INTERFACE_DENSITY_KEY) === value
  } catch {
    return false
  }
}

/**
 * Apply the interface density attribute to the document root.
 * @param root - document root receiving the density attribute.
 * @param value - stored density choice.
 */
export function applyInterfaceDensity(root: InterfaceDensityRoot, value: InterfaceDensity): void {
  root.setAttribute(INTERFACE_DENSITY_ATTRIBUTE, value)
}
