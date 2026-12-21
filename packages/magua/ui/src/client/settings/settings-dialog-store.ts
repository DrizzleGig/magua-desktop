/** Workspace-local open state and active destination for the settings overlay. */
import { DEFAULT_SETTINGS_DESTINATION, type SettingsDestinationId } from './destinations.ts'

/** Snapshot read by the settings overlay and its trigger surfaces. */
export interface SettingsDialogState {
  /** Whether the overlay is currently mounted and shown. */
  readonly open: boolean
  /** Standalone views share actions, without changing the last settings tab. */
  readonly community?: boolean
  readonly market?: boolean
  readonly destination: SettingsDestinationId
}

/** Bare observable source handed to the renderer through an inject `hooks` compartment. */
export interface SettingsDialogSource {
  /** @returns the current immutable snapshot; the reference changes only on a state change. */
  getSnapshot(): SettingsDialogState
  /** @param listener - called after each published snapshot. @returns an unsubscribe callback. */
  subscribe(listener: () => void): () => void
}

/** One plugin-owned settings dialog store created by `apply`; never a module singleton. */
export interface SettingsDialogStore {
  readonly source: SettingsDialogSource
  /**
   * Open the overlay. Without an explicit destination the last selected one stays active.
   * @param destination - optional destination resolved from an entry or legacy section.
   */
  open(destination?: SettingsDestinationId | 'market', community?: boolean): void
  /** Close the overlay while keeping the active destination for the next open. */
  close(): void
  /**
   * Change the destination while the overlay is open or closed.
   * @param destination - destination to show.
   */
  select(destination: SettingsDestinationId): void
}

/**
 * Create a settings dialog store instance for one plugin application.
 * @param initialDestination - destination shown before any selection; defaults to the current-writing page.
 * @returns the observable source and its complete mutation API.
 */
export function createSettingsDialogStore(
  initialDestination: SettingsDestinationId = DEFAULT_SETTINGS_DESTINATION,
): SettingsDialogStore {
  let snapshot: SettingsDialogState = { open: false, destination: initialDestination }
  const listeners = new Set<() => void>()
  const publish = (next: SettingsDialogState): void => {
    if (next.market === snapshot.market && next.community === snapshot.community && next.open === snapshot.open && next.destination === snapshot.destination) return
    snapshot = next
    for (const listener of [...listeners]) listener()
  }
  return {
    source: {
      getSnapshot: () => snapshot,
      subscribe: (listener) => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    open: (destination, community) => {
      if (destination === 'market' || community) {
        publish({ open: true, destination: snapshot.destination, ...(community ? { community } : { market: true }) })
      } else {
        publish({ open: true, destination: destination ?? snapshot.destination })
      }
    },
    close: () => {
      publish({ open: false, destination: snapshot.destination })
    },
    select: (destination) => {
      publish({ open: snapshot.open, destination })
    },
  }
}
