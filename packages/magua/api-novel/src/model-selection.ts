/** Host-side validation and fallback for independent generation model routes. */
import { NovelError } from '@magua/novel-core'
import type { ModelSelection } from './types.ts'

/** Minimal Host default-model view read only when a request omits its selection. */
export interface DefaultModelSource {
  /** @returns the configured default model route. */
  currentSelection(): ModelSelection
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

/**
 * Validate one explicit model route at the Remote boundary.
 * @param value - selection received from a client.
 * @returns a route containing provider, model, and optional reasoning effort, with original strings preserved.
 * @throws {NovelError} when the selection is not an object or any recognized field is invalid.
 */
export function parseModelSelection(value: unknown): ModelSelection {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new NovelError('INVALID_INPUT', '模型选择格式无效')
  }
  const { provider, model, reasoningEffort } = value as {
    provider?: unknown
    model?: unknown
    reasoningEffort?: unknown
  }
  if (!isNonEmptyString(provider)) throw new NovelError('INVALID_INPUT', '模型选择缺少有效的 provider')
  if (!isNonEmptyString(model)) throw new NovelError('INVALID_INPUT', '模型选择缺少有效的 model')
  if (reasoningEffort !== undefined && !isNonEmptyString(reasoningEffort)) {
    throw new NovelError('INVALID_INPUT', '模型选择的 reasoningEffort 必须是非空字符串')
  }
  return {
    provider,
    model,
    ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
  }
}

/**
 * Resolve the model route one generation request sends.
 * An explicit selection is validated and used verbatim without reading the default;
 * only an omitted selection falls back to the Host default-model service.
 * @param explicit - optional selection supplied by the requesting Session.
 * @param model - Host default-model service, absent when no default model is configured.
 * @returns the validated route to send to the model provider.
 * @throws {NovelError} when an explicit selection is invalid, or no selection is supplied and no valid default exists.
 */
export function resolveModelSelection(explicit: unknown, model: DefaultModelSource | undefined): ModelSelection {
  if (explicit !== undefined) return parseModelSelection(explicit)
  if (model === undefined) throw new NovelError('INVALID_INPUT', '没有可用的默认模型，请先在设置里选择模型')
  try {
    return parseModelSelection(model.currentSelection())
  } catch (error: unknown) {
    if (error instanceof NovelError) {
      throw new NovelError('INVALID_INPUT', '默认模型配置无效，请先在设置里重新选择模型')
    }
    throw error
  }
}
