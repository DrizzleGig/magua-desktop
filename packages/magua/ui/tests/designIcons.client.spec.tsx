// @vitest-environment jsdom
/** The Magua icon registry stays SVG-only, restricted by name, and driven by semantic tokens. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MaguaIcon } from '../src/client/design/MaguaIcon.tsx'
import { MAGUA_ICON_PRIMITIVES } from '../src/client/design/icon-data.ts'
import { MAGUA_ICON_NAMES, isMaguaIconName } from '../src/client/design/icon-names.ts'
import tokens from '../src/client/design/magua-tokens.module.css'
import { zh } from '../src/client/locales.ts'
import { OnboardingLaunch, type OnboardingLaunchProps } from '../src/client/onboarding/OnboardingLaunch.tsx'
import { WORKSPACE_MODES } from '../src/client/onboarding/state.ts'
import { GLOBAL_NAV, PANEL, navItemsForMode } from '../src/client/workspace/mode-registry.ts'

afterEach(cleanup)

function source(path: string): string {
  return readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
}

describe('Magua icon registry', () => {
  it('registers unique ASCII names backed by non-empty vector primitives', () => {
    expect(MAGUA_ICON_NAMES.length).toBeGreaterThan(0)
    expect(new Set(MAGUA_ICON_NAMES).size).toBe(MAGUA_ICON_NAMES.length)
    for (const name of MAGUA_ICON_NAMES) {
      expect(name).toMatch(/^[a-z][a-zA-Z]*$/u)
      expect(isMaguaIconName(name)).toBe(true)
      const primitives = MAGUA_ICON_PRIMITIVES[name]
      expect(primitives.length).toBeGreaterThan(0)
      for (const primitive of primitives) {
        if (primitive.kind === 'stroke') expect(primitive.d.trim().length).toBeGreaterThan(0)
        else expect(primitive.r).toBeGreaterThan(0)
      }
    }
    for (const expected of ['book', 'branch', 'role', 'box', 'chat', 'lib', 'settings', 'tile', 'side', 'people']) {
      expect(MAGUA_ICON_NAMES).toContain(expected)
    }
  })

  it('rejects symbol glyphs and brand artwork as icon names', () => {
    for (const rejected of ['⚙', '✎', '群', 'magua', 'not-an-icon', '']) {
      expect(isMaguaIconName(rejected)).toBe(false)
    }
  })

  it('renders every registered icon as decorative SVG without character fallback', () => {
    for (const name of MAGUA_ICON_NAMES) {
      const { container, unmount } = render(<MaguaIcon name={name} />)
      const svg = container.querySelector('svg')
      expect(svg, name).not.toBeNull()
      expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24')
      expect(svg?.getAttribute('width')).toBe('18')
      expect(svg?.getAttribute('height')).toBe('18')
      expect(svg?.getAttribute('fill')).toBe('none')
      expect(svg?.getAttribute('stroke')).toBe('currentColor')
      expect(svg?.getAttribute('stroke-width')).toBe('1.7')
      expect(svg?.getAttribute('stroke-linecap')).toBe('round')
      expect(svg?.getAttribute('stroke-linejoin')).toBe('round')
      expect(svg?.getAttribute('aria-hidden')).toBe('true')
      expect(svg?.getAttribute('role')).toBeNull()
      expect(svg?.getAttribute('data-magua-icon')).toBe(name)
      expect(svg?.querySelectorAll('path, circle').length).toBeGreaterThan(0)
      expect(svg?.textContent).toBe('')
      unmount()
    }
  })

  it('exposes an accessible image only when the caller supplies a localized label', () => {
    const { rerender } = render(<MaguaIcon name="settings" size={25} label="设置" />)
    const image = screen.getByRole('img', { name: '设置' })
    expect(image.getAttribute('width')).toBe('25')
    expect(image.getAttribute('height')).toBe('25')
    expect(image.getAttribute('aria-hidden')).toBeNull()
    expect(image.querySelector('title')?.textContent).toBe('设置')
    rerender(<MaguaIcon name="settings" />)
    expect(screen.queryByRole('img')).toBeNull()
  })
})

describe('Magua design tokens', () => {
  const tokensCss = source('../src/client/design/magua-tokens.module.css')

  it('maps semantic color roles to host alias tokens inside a local scope class', () => {
    expect(tokens.scope).toBeTruthy()
    expect(tokensCss).toMatch(/\.scope\s*\{/u)
    const mappings: ReadonlyArray<readonly [string, string]> = [
      ['--magua-paper', '--dsw-alias-bg-base'],
      ['--magua-rail', '--dsw-alias-bg-layer-2'],
      ['--magua-soft', '--dsw-alias-bg-layer-3'],
      ['--magua-ink', '--dsw-alias-label-primary'],
      ['--magua-muted', '--dsw-alias-label-secondary'],
      ['--magua-caption', '--dsw-alias-label-caption'],
      ['--magua-edge', '--dsw-alias-border-l2'],
      ['--magua-hairline', '--dsw-alias-border-l1'],
      ['--magua-success', '--dsw-alias-state-success-primary'],
      ['--magua-warning', '--dsw-alias-state-warn-primary'],
    ]
    for (const [maguaName, hostName] of mappings) {
      expect(tokensCss).toContain(`${maguaName}: var(${hostName});`)
    }
    expect(tokensCss).not.toMatch(/#[0-9a-f]{3,8}\b/iu)
    expect(tokensCss).not.toContain('--dsw-static-')
  })

  it('defines every Magua token consumed by the migrated Magua surfaces', () => {
    const sheets = [
      '../src/client/MaguaSidebar.module.css',
      '../src/client/MaguaChat.module.css',
      '../src/client/onboarding/OnboardingLaunch.module.css',
    ]
    const referenced = new Set(sheets.flatMap(path => [...source(path).matchAll(/var\((--magua-[\w-]+)\)/gu)].map(match => match[1])))
    expect(referenced.size).toBeGreaterThan(0)
    for (const name of referenced) expect(tokensCss, name).toContain(`${name}:`)
  })
})

describe('mode navigation icons', () => {
  it('uses only registered icon names in global and per-mode navigation', () => {
    expect(GLOBAL_NAV.map(item => item.icon)).toEqual(['settings', 'tile'])
    for (const mode of WORKSPACE_MODES) {
      const items = navItemsForMode(mode)
      expect(items.length).toBeGreaterThan(0)
      for (const item of items) expect(isMaguaIconName(item.icon), `${mode}:${item.id}`).toBe(true)
    }
    expect(navItemsForMode('roleplay').find(item => item.id === PANEL.groups)?.icon).toBe('people')
    expect(navItemsForMode('roleplay').find(item => item.id === PANEL.roleplay)?.icon).toBe('role')
    expect(navItemsForMode('creative').find(item => item.id === PANEL.creative)?.icon).toBe('box')
  })
})

describe('mode hub icons', () => {
  it('renders the four mode icons and enter arrows from the shared registry', () => {
    const t = ((key: keyof typeof zh): string => zh[key]) as OnboardingLaunchProps['t']
    const { container } = render(<OnboardingLaunch t={t} onSelect={() => {}} />)
    const expected: ReadonlyArray<readonly [string, string]> = [
      ['长篇小说', 'book'],
      ['同人小说', 'branch'],
      ['角色对话', 'role'],
      ['创造模式', 'box'],
    ]
    for (const [title, icon] of expected) {
      const card = screen.getByText(title).closest('button')
      expect(card, title).not.toBeNull()
      expect(card?.querySelector('svg')?.getAttribute('data-magua-icon'), title).toBe(icon)
      expect(card?.querySelectorAll('svg[data-magua-icon="arrow"]').length, title).toBe(1)
    }
    expect([...container.querySelectorAll('svg[data-magua-icon]')]
      .every(svg => svg.getAttribute('aria-hidden') === 'true')).toBe(true)
  })
})
