/** Model-selection presentation configuration shared by the Host and Client faces; types only. */
import type { Volatile } from '@deepseek-ai/cordis'

/** Product-configurable surface options for the model-selection plugin. */
export interface ModelSelectionSurfaceConfig {
  /**
   * Hide the generic composer model seat while retaining the /model command,
   * directory service, and every model label/options/pane slot. Defaults to
   * false so a plain DSH profile keeps its generic seat.
   */
  hideComposerSeat?: Volatile<boolean>
}
