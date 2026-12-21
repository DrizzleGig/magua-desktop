/**
 * Agent-preset surface plugin, node half. The empty apply exists so the plugin
 * appears in the host cordis.yml / Loader; the browser half ships the
 * General-settings row through exports["./client"], discovered from the
 * package.json dsh.client declaration.
 */

import z from '@deepseek-ai/schemastery'
import type { AgentPresetSurfaceConfig } from './types.ts'

/** Host-validated presentation values synchronized to the browser face. */
export type Config = AgentPresetSurfaceConfig

/** Runtime schema for the shared presentation values. */
export const Config = z.object({
  showSessionLabel: z.boolean().default(true).volatile(),
})

/** Host plugin body — no host-side behavior for this surface plugin. */
export function apply(): void {}
