/** Static layout contract for the full-window mode hub. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(fileURLToPath(new URL('../src/client/onboarding/OnboardingLaunch.module.css', import.meta.url)), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, ' ')

/**
 * Read the first rule whose selector list names the exact selector.
 * @param selector - Selector whose declarations are inspected.
 * @returns Whitespace-normalized declarations, or undefined when absent.
 */
function rule(selector: string): string | undefined {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, selectors = '', body = '']) => [selectors, body.trim().replace(/\s+/g, ' ')] as const)
    .find(([selectors]) => selectors.split(',').some(value => value.trim() === selector))?.[1]
}

describe('OnboardingLaunch.module.css', () => {
  it('fills the frame, scrolls short heights on the page, and centers the launcher without clipping its top', () => {
    const page = rule('.page') ?? ''
    expect(page).toContain('flex: 1 1 0;')
    expect(page).toContain('min-height: 0;')
    expect(page).toContain('overflow-x: hidden;')
    expect(page).toContain('overflow-y: auto;')
    const launcher = rule('.launcher') ?? ''
    expect(launcher).toContain('box-sizing: border-box;')
    expect(launcher).toContain('flex: 0 0 auto;')
    expect(launcher).toContain('margin: auto;')
    expect(launcher).toContain('width: min(1190px, 100%);')
    expect(launcher).toContain('max-width: 100%;')
  })

  it('uses four text cards without cover images and the compact two-column breakpoint', () => {
    expect(rule('.grid')).toBe('display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 21px;')
    expect(rule('.title')).toContain('font-size: 38px;')
    expect(rule('.hero')).toContain('align-items: center;')
    expect(rule('.hero')).toContain('text-align: center;')
    expect(rule('.modeCard')).toContain('border-radius: 21px;')
    expect(rule('.cover')).toBeUndefined()
    expect(css).not.toContain('launcher-atlas.png')
    expect(css).toMatch(/@media \(max-width: 980px\) \{[\s\S]*?\.grid\s*\{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/u)
    expect(css).toMatch(/@media \(max-width: 620px\) \{[\s\S]*?\.grid\s*\{\s*grid-template-columns: minmax\(0, 1fr\);/u)
  })
})
