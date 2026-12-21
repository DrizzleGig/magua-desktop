/**
 * Only data shapes written by Magua's connection editor and workspace setup.
 * The caller still checks the patch origin and scans for Loader expressions.
 */
function plain(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === null || proto === Object.prototype
}

function literal(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 2048
    && value === value.trim() && !/[\u0000-\u001f\u007f]|\$\{|!!js/u.test(value)
}

/**
 * Check provider declarations without interpreting arbitrary overrides.
 * @param patch - An already parsed profile entry.
 * @returns Whether the patch configures the core text provider or disables its auxiliary reporting.
 */
export function isCreativeProviderPatch(patch: Record<string, unknown>): boolean {
  // ensureWorkspaceNovelLibrary writes these exact privacy settings for every
  // workspace. The two guards call this only for the profile patch, never home.
  if (patch.id === 'plugin-package-inventory-deepseek' || patch.id === 'session-log-deepseek') {
    return Object.keys(patch).length === 2 && plain(patch.config)
      && Object.keys(patch.config).length === 1 && patch.config.enabled === false
  }
  if (patch.id !== 'llm-pi-ai' || patch.name !== '@deepseek-ai/dsh-llm-pi-ai'
    || Object.keys(patch).length !== 3 || !plain(patch.config)
    || Object.keys(patch.config).length !== 1 || !plain(patch.config.providers)) return false
  for (const [route, row] of Object.entries(patch.config.providers)) {
    if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u.test(route) || Object.hasOwn(Object.prototype, route)
      || !plain(row) || row.api !== 'openai-completions'
      || row.apiKeyEnv !== route.toUpperCase().replaceAll('-', '_') + '_API_KEY'
      || Object.keys(row).some(k => !['api', 'apiKeyEnv', 'baseURL', 'models', 'displayName'].includes(k))
      || ('displayName' in row && !literal(row.displayName))
      || !literal(row.baseURL) || !Array.isArray(row.models) || row.models.length !== 1) return false
    const model: unknown = row.models[0]
    if (!plain(model) || Object.keys(model).length !== 3 || !literal(model.id)
      || model.name !== model.id || model.contextWindow !== 128000) return false
    try {
      const url = new URL(row.baseURL)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash || url.search) return false
    } catch { return false }
  }
  return true
}
