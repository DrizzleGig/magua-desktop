/**
 * Upstream official artwork is intentionally not mounted in Magua. The
 * sidebar falls back to the author's black-and-white Magua mark, and the home
 * whale frame stays absent; registering the official mark here would replace
 * that fallback with the DSH whale.
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'

/** No services are needed: this package contributes no brand artwork in Magua. */
export const inject: string[] = []

/**
 * Keep the upstream brand package inert so the Magua fallback remains visible.
 * @param _ctx - Client root context.
 */
export function apply(_ctx: ClientContext): void {}
