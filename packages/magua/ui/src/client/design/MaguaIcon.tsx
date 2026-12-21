/** Monochrome Magua icon rendered from the restricted design registry. */
import type { ReactElement } from 'react'
import { MAGUA_ICON_PRIMITIVES } from './icon-data.ts'
import type { MaguaIconName } from './icon-names.ts'
import css from './MaguaIcon.module.css'

/** Props for one Magua icon. */
export interface MaguaIconProps {
  /** Registered icon name. */
  readonly name: MaguaIconName
  /** Rendered edge length in CSS px; defaults to 18. */
  readonly size?: number
  /** Accessible name; omit for decorative icons that assistive technology should skip. */
  readonly label?: string
  /** Extra class names applied to the root SVG. */
  readonly className?: string
}

/**
 * Render one monochrome icon from the Magua design registry.
 * @param props - icon name, size, optional accessible label, and class name.
 * @returns an inline SVG that inherits `currentColor`.
 */
export function MaguaIcon({ name, size = 18, label, className }: MaguaIconProps): ReactElement {
  const decorative = label === undefined
  return (
    <svg
      className={className === undefined ? css.icon : `${css.icon} ${className}`}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      data-magua-icon={name}
      aria-hidden={decorative ? true : undefined}
      role={decorative ? undefined : 'img'}
      aria-label={label}
    >
      {decorative ? null : <title>{label}</title>}
      {MAGUA_ICON_PRIMITIVES[name].map((primitive, index) => primitive.kind === 'dot'
        ? <circle key={index} cx={primitive.cx} cy={primitive.cy} r={primitive.r} fill="currentColor" stroke="none" />
        : <path key={index} d={primitive.d} />)}
    </svg>
  )
}
