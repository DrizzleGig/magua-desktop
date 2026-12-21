import type { Context } from '@deepseek-ai/cordis'

/** Upstream plugin name. */
export declare const name: string

/** Upstream Schemastery config schema. */
export declare const Config: unknown

/** Mount the upstream market host. */
export declare function apply(ctx: Context, config?: unknown): void
