/** Plugin-contributed commands for the workbench command palette. */

/** One command a client plugin contributes to the palette. */
export interface PluginPaletteCommand {
  /** Stable id unique within the registry. */
  readonly id: string
  /** Label resolved at render time so locale switches stay current. */
  readonly label: () => string
  /** Optional extra search keywords. */
  readonly keywords?: readonly string[]
  /** Run the command after the palette closes. */
  readonly run: () => void
}

const commands = new Map<string, PluginPaletteCommand>()
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) listener()
}

/**
 * Register one plugin palette command.
 * A re-registration under the same id replaces the earlier command, so a
 * plugin re-applied by the client runtime stays mountable.
 * The label is resolved lazily at render time; registration never calls it,
 * so a plugin may register before its locale helper is initialized.
 * @param command - the command to add.
 * @returns a disposer that removes it.
 * @throws when the id is blank.
 */
export function registerPluginPaletteCommand(command: PluginPaletteCommand): () => void {
  if (command.id.trim() === '') {
    throw new Error('plugin palette command needs a non-empty id')
  }
  commands.set(command.id, command)
  notify()
  return () => {
    if (commands.delete(command.id)) notify()
  }
}

/** @returns registered plugin commands in registration order. */
export function pluginPaletteCommands(): readonly PluginPaletteCommand[] {
  return [...commands.values()]
}

/**
 * Subscribe to registration changes.
 * @param listener - called after every add or remove.
 * @returns an unsubscribe function.
 */
export function subscribePluginPaletteCommands(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
