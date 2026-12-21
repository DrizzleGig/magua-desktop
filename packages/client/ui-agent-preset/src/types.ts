/** Agent-preset surface configuration shared by the Host and Client faces; types only. */
import type { Volatile } from '@deepseek-ai/cordis'

/** Product-configurable presentation around the generic agent-preset surfaces. */
export interface AgentPresetSurfaceConfig {
  /**
   * Show the read-only session-header preset label. Defaults to true so a
   * plain DSH profile keeps every generic preset surface.
   */
  showSessionLabel?: Volatile<boolean>
}
