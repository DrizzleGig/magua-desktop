/**
 * Model selection plugin, node half. Pure UI plugin: the empty apply exists
 * so the plugin appears in the host cordis.yml / Loader; the browser half
 * ships via exports["./client"], discovered through the package.json
 * dsh.client declaration.
 */

import z from '@deepseek-ai/schemastery'
import type { ModelSelectionSurfaceConfig } from './types.ts'

/** Host-validated presentation values synchronized to the browser face. */
export type Config = ModelSelectionSurfaceConfig

/** Runtime schema for the shared presentation values. */
export const Config = z.object({
  hideComposerSeat: z.boolean().default(false).volatile(),
})

/** Host plugin body — no host-side behavior for this surface plugin. */
export function apply(): void {}
