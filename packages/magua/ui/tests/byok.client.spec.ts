import { describe, expect, it } from 'vitest'
import { buildCustomProviderProfile, customProviderProblem, parseCustomProviders, providerExists, providerKeyRef } from '../src/client/byok.ts'

const input = {
  route: 'acme-gateway',
  displayName: 'Acme Gateway',
  baseURL: 'https://gateway.acme.example/v1',
  model: 'acme-think',
  apiKey: 'sk-test',
}

describe('byok custom provider', () => {
  it('derives an upper-snake-case credential reference', () => {
    expect(providerKeyRef('acme-gateway')).toBe('ACME_GATEWAY_API_KEY')
  })

  it('builds an OpenAI-compatible provider profile', () => {
    expect(buildCustomProviderProfile(input)).toEqual({
      displayName: 'Acme Gateway',
      apiKeyEnv: 'ACME_GATEWAY_API_KEY',
      api: 'openai-completions',
      baseURL: 'https://gateway.acme.example/v1',
      models: [{ id: 'acme-think', name: 'acme-think', contextWindow: 128_000 }],
    })
  })

  it('rejects malformed routes and endpoints', () => {
    expect(customProviderProblem({ ...input, route: '1bad' })).toBe('route')
    expect(customProviderProblem({ ...input, baseURL: 'ftp://example.test' })).toBe('baseURL')
    expect(customProviderProblem({ ...input, baseURL: 'https://user:pass@example.test/v1' })).toBe('baseURL')
  })

  it('requires a model and a key', () => {
    expect(customProviderProblem({ ...input, model: ' ' })).toBe('model')
    expect(customProviderProblem({ ...input, apiKey: '' })).toBe('key')
  })

  it('detects an existing provider route', () => {
    const value = { providers: { 'acme-gateway': { api: 'openai-completions' } } }
    expect(providerExists(value, 'acme-gateway')).toBe(true)
    expect(providerExists(value, 'other')).toBe(false)
    expect(providerExists(null, 'acme-gateway')).toBe(false)
  })

  it('allows an empty key when editing an existing provider', () => {
    const draft = { ...input, apiKey: '' }
    expect(customProviderProblem(draft)).toBe('key')
    expect(customProviderProblem(draft, false)).toBeUndefined()
  })

  it('parses provider rows and model ids', () => {
    const value = {
      providers: {
        zeta: { baseURL: 'https://zeta.test/v1', models: [{ id: 'z1' }, { id: 7 }] },
        alpha: { displayName: 'Alpha', models: [{ id: 'a1' }] },
      },
    }
    expect(parseCustomProviders(value)).toEqual([
      { route: 'alpha', displayName: 'Alpha', models: ['a1'] },
      { route: 'zeta', baseURL: 'https://zeta.test/v1', models: ['z1'] },
    ])
    expect(parseCustomProviders(null)).toEqual([])
  })
})
