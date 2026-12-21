/** Build the llm-pi-ai provider profile Magua writes for a custom BYOK route. */

/** One hand-declared provider the author adds from Magua settings. */
export interface CustomProviderInput {
  /** Route id used by the settings key and the credential reference. */
  route: string
  /** Human-readable provider name; empty uses the route. */
  displayName: string
  /** OpenAI-compatible base URL. */
  baseURL: string
  /** One model id served by the endpoint. */
  model: string
  /** The author's API key; stored in credentials, never in settings. */
  apiKey: string
}

/** JSON value accepted by the settings Remote. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

/** The `providers.<route>` profile written into the `llm-pi-ai` settings section. */
export interface CustomProviderProfile extends Record<string, JsonValue> {
  displayName?: string
  apiKeyEnv: string
  api: 'openai-completions'
  baseURL: string
  models: Array<{ id: string; name: string; contextWindow: number }>
}

/** Route ids that are safe as settings keys and credential-name stems. */
const ROUTE_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u

/**
 * Derive the credential reference for one route, matching the models settings page.
 * @param route - provider route id.
 * @returns an upper-snake-case credential reference.
 */
export function providerKeyRef(route: string): string {
  return `${route.toUpperCase().replace(/[^A-Z0-9]+/gu, '_')}_API_KEY`
}

/**
 * Validate one custom-provider draft.
 * @param input - author-provided fields.
 * @returns a field code, or undefined when the draft can be written.
 */
export function customProviderProblem(input: CustomProviderInput, requireKey = true): 'route' | 'baseURL' | 'model' | 'key' | undefined {
  if (!ROUTE_PATTERN.test(input.route)) return 'route'
  try {
    const url = new URL(input.baseURL)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'baseURL'
    if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') return 'baseURL'
  } catch {
    return 'baseURL'
  }
  if (input.model.trim() === '') return 'model'
  if (requireKey && input.apiKey.trim() === '') return 'key'
  return undefined
}

/** One provider row shown under Settings > Models. */
export interface CustomProviderSummary {
  route: string
  displayName?: string
  baseURL?: string
  models: string[]
}

/**
 * Read the provider rows declared in the `llm-pi-ai` settings value.
 * @param value - settings namespace value.
 * @returns provider rows sorted by route.
 */
export function parseCustomProviders(value: JsonValue): CustomProviderSummary[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return []
  const providers = value.providers
  if (providers === null || providers === undefined || typeof providers !== 'object' || Array.isArray(providers)) {
    return []
  }
  const rows: CustomProviderSummary[] = []
  for (const [route, raw] of Object.entries(providers)) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) continue
    const profile = raw as Record<string, JsonValue>
    const rawModels = profile.models
    const models = Array.isArray(rawModels)
      ? rawModels.flatMap((model) => {
        if (model === null || typeof model !== 'object' || Array.isArray(model)) return []
        const id = (model as Record<string, JsonValue>).id
        return typeof id === 'string' ? [id] : []
      })
      : []
    rows.push({
      route,
      ...typeof profile.displayName === 'string' ? { displayName: profile.displayName } : {},
      ...typeof profile.baseURL === 'string' ? { baseURL: profile.baseURL } : {},
      models,
    })
  }
  return rows.sort((left, right) => left.route.localeCompare(right.route))
}

/**
 * Check whether the `llm-pi-ai` value already declares one provider route.
 * @param value - settings namespace value read from the Host.
 * @param route - provider route id.
 * @returns true when the route exists.
 */
export function providerExists(value: JsonValue, route: string): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const providers = value.providers
  if (providers === null || providers === undefined || typeof providers !== 'object' || Array.isArray(providers)) {
    return false
  }
  return Object.hasOwn(providers, route)
}

/**
 * Build the settings profile for one custom provider.
 * @param input - a validated author draft.
 * @returns the `providers.<route>` value.
 */
export function buildCustomProviderProfile(input: CustomProviderInput, requireKey = true): CustomProviderProfile {
  const problem = customProviderProblem(input, requireKey)
  if (problem !== undefined) throw new Error(`custom provider: invalid ${problem}`)
  const model = input.model.trim()
  return {
    ...input.displayName.trim() === '' ? {} : { displayName: input.displayName.trim() },
    apiKeyEnv: providerKeyRef(input.route),
    api: 'openai-completions',
    baseURL: input.baseURL.trim(),
    models: [{ id: model, name: model, contextWindow: 128_000 }],
  }
}
