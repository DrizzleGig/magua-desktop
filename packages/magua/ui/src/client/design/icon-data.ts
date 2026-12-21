/** Vector primitives for the restricted Magua icon registry, transcribed from the design icon set. */
import type { MaguaIconName } from './icon-names.ts'

/** One monochrome primitive drawn in the shared 24 × 24 viewBox. */
export type MaguaIconPrimitive =
  | { readonly kind: 'stroke'; readonly d: string }
  | { readonly kind: 'dot'; readonly cx: number; readonly cy: number; readonly r: number }

/** Stroke paths and filled dots for every registered icon name. */
export const MAGUA_ICON_PRIMITIVES: Readonly<Record<MaguaIconName, readonly MaguaIconPrimitive[]>> = {
  'arrow': [
    { kind: 'stroke', d: 'M4 12h16M14 6l6 6-6 6' },
  ],
  'back': [
    { kind: 'stroke', d: 'M20 12H4M10 6l-6 6 6 6' },
  ],
  'bell': [
    { kind: 'stroke', d: 'M5 15V9a7 7 0 0 1 14 0v6l2 3H3zM10 21q2 2 4 0' },
  ],
  'book': [
    { kind: 'stroke', d: 'M3 5Q7 3 12 6Q17 3 21 5v14Q17 17 12 20Q7 17 3 19Z M12 6v14' },
  ],
  'box': [
    { kind: 'stroke', d: 'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5' },
  ],
  'branch': [
    { kind: 'stroke', d: 'M6 8v8m0-2q1-3 6-3t6-3M9 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M9 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0' },
  ],
  'chat': [
    { kind: 'stroke', d: 'M5 15C.2 8 5 3.5 12 3.5S23 9 20 15c-1.7 3-5 4.5-10 4l-6 2Z' },
    { kind: 'dot', cx: 8, cy: 11, r: 1.15 },
    { kind: 'dot', cx: 12, cy: 11, r: 1.15 },
    { kind: 'dot', cx: 16, cy: 11, r: 1.15 },
  ],
  'code': [
    { kind: 'stroke', d: 'M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16' },
  ],
  'connect': [
    { kind: 'stroke', d: 'M9 15l6-6M11 6l2-2c5-5 12 2 7 7l-2 2M6 11l-2 2c-5 5 2 12 7 7l2-2' },
  ],
  'create': [
    { kind: 'stroke', d: 'M3 7l9-5 9 5-9 5z M3 12l9 5 9-5 M3 17l9 5 9-5' },
  ],
  'data': [
    { kind: 'stroke', d: 'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0M4 6v12a8 3 0 1 0 16 0V6M4 12a8 3 0 1 0 16 0' },
  ],
  'dots': [
    { kind: 'dot', cx: 5, cy: 16, r: 1.9 },
    { kind: 'dot', cx: 12, cy: 12, r: 2.6 },
    { kind: 'dot', cx: 20, cy: 7, r: 3.1 },
  ],
  'down': [
    { kind: 'stroke', d: 'M6 9l6 6 6-6' },
  ],
  'edit': [
    { kind: 'stroke', d: 'M13 4H6q-3 0-3 3v11q0 3 3 3h11q3 0 3-3v-5M10 11l8-8q1-1 2 0l1 1q1 1 0 2l-8 8-4 1zM16.5 5l3 3' },
  ],
  'expand': [
    { kind: 'stroke', d: 'M4 9V4h5M15 4h5v5M4 15v5h5M15 20h5v-5' },
  ],
  'eye': [
    { kind: 'stroke', d: 'M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0' },
  ],
  'eyeOff': [
    { kind: 'stroke', d: 'M3 3l18 18M8 6q7-5 14 6l-3 3M4 9l-2 3q6 10 14 6' },
  ],
  'fan': [
    { kind: 'stroke', d: 'M5 19C9 10 17 15 19 5 M5 19C8 10 10 9 7 4 M14 6l5-1 .6 5 M4 8l3-4 4 2 M4 19l3 1' },
  ],
  'files': [
    { kind: 'stroke', d: 'M4 7h9q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V9q0-2 2-2Z M8 4q.4-2 2-2h10q2 0 2 2v10q0 2-2 2h-2 M6 11h5M6 15h3' },
  ],
  'flag': [
    { kind: 'stroke', d: 'M5 21V4q4-3 8 0t7 0v10q-3 3-7 0t-8 0' },
  ],
  'folder': [
    { kind: 'stroke', d: 'M2 7q0-3 3-3h4l3 3h7q3 0 3 3v7q0 3-3 3H5q-3 0-3-3Z' },
  ],
  'globe': [
    { kind: 'stroke', d: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18' },
  ],
  'inbox': [
    { kind: 'stroke', d: 'M3 14l3-9h12l3 9v5q0 2-2 2H5q-2 0-2-2ZM3 14h5l2 3h4l2-3h5' },
  ],
  'key': [
    { kind: 'stroke', d: 'M15 5a6 6 0 1 1-2 10l-6 6H3v-4l6-6q-1-5 6-6zM16 9h.1' },
  ],
  'keyboard': [
    { kind: 'stroke', d: 'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2M6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 16h8' },
  ],
  'layers': [
    { kind: 'stroke', d: 'M12 3 2 8l10 5 10-5z M3 13l9 4 9-4M3 17l9 4 9-4' },
  ],
  'leaf': [
    { kind: 'stroke', d: 'M4 19C-1 8 12 6 21 3q0 21-17 16zM3 22l12-12' },
  ],
  'lib': [
    { kind: 'stroke', d: 'M4 4v16M8 4v16M11 20V5 M14 5l3-1 4 15-3.5 1z' },
  ],
  'lock': [
    { kind: 'stroke', d: 'M8 10V7a4 4 0 1 1 8 0v3M7 10h10q2 0 2 2v7q0 2-2 2H7q-2 0-2-2v-7q0-2 2-2ZM12 15v2' },
  ],
  'mode': [
    { kind: 'dot', cx: 6, cy: 6, r: 3.55 },
    { kind: 'dot', cx: 18, cy: 6, r: 3.55 },
    { kind: 'dot', cx: 6, cy: 18, r: 3.55 },
    { kind: 'dot', cx: 18, cy: 18, r: 3.55 },
  ],
  'moon': [
    { kind: 'stroke', d: 'M20 14a8.8 8.8 0 0 1-10-11A9.3 9.3 0 1 0 20 14Z M18 3v5M15.5 5.5h5' },
  ],
  'more': [
    { kind: 'dot', cx: 5, cy: 12, r: 1.5 },
    { kind: 'dot', cx: 12, cy: 12, r: 1.5 },
    { kind: 'dot', cx: 19, cy: 12, r: 1.5 },
  ],
  'music': [
    { kind: 'stroke', d: 'M9 17V5l11-2v12M9 17c0 5-8 5-7 1q1-3 7-2M20 15c0 5-8 5-7 1q1-3 7-2' },
  ],
  'next': [
    { kind: 'stroke', d: 'M9 6l6 6-6 6' },
  ],
  'novel': [
    { kind: 'stroke', d: 'M3 7Q7 7 12 10Q17 7 21 7v12Q16 18 12 21Q8 18 3 19Z M12 10v11 M10 4h4 M12 2v4' },
  ],
  'ok': [
    { kind: 'stroke', d: 'M4.5 12l5 5 10-11' },
  ],
  'outline': [
    { kind: 'stroke', d: 'M6 4h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V7q0-3 3-3ZM15 4v16' },
  ],
  'pen': [
    { kind: 'stroke', d: 'M3 21q1-5 3-8l9-9q3-2 5 0t0 5l-9 9q-3 2-8 3M14 6l4 4M6 13l5 5' },
  ],
  'people': [
    { kind: 'stroke', d: 'M12 8a4 4 0 1 0-8 0 4 4 0 1 0 8 0M2 20c0-8 13-8 13 0M16 4a4 4 0 0 1 0 8M18 15q4 .9 4 5' },
  ],
  'person': [
    { kind: 'stroke', d: 'M15 8a4 4 0 1 0-8 0 4 4 0 1 0 8 0 M3 20c.4-8 15-8 16 0' },
  ],
  'pin': [
    { kind: 'stroke', d: 'M3.5 20.5 9 15M13 3l8 8M14.5 4.5 9 10q-3-.6-5 1l9 9q1.6-2 .9-5l5.6-5.5' },
  ],
  'play': [
    { kind: 'stroke', d: 'M7 4v16l13-8z' },
  ],
  'plus': [
    { kind: 'stroke', d: 'M5 12h14M12 5v14' },
  ],
  'prev': [
    { kind: 'stroke', d: 'M15 6l-6 6 6 6' },
  ],
  'quote': [
    { kind: 'stroke', d: 'M9 6q-6 2-6 10h6v-6H5M20 6q-6 2-6 10h6v-6h-4' },
  ],
  'role': [
    { kind: 'stroke', d: 'M13.7 13.7Q12 15 9 15L4 18l1-4A6 6 0 0 1 3 9C3 1 18 1 17 9M13 11c-4 3-2 9 4 9l4 1-1-3q2-2 1-5-2-5-8-2Z' },
  ],
  'screen': [
    { kind: 'stroke', d: 'M4 4h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V6q0-2 2-2zM8 21h8M12 18v3' },
  ],
  'search': [
    { kind: 'stroke', d: 'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0M16 16l5 5' },
  ],
  'send': [
    { kind: 'stroke', d: 'M12 20V4M5 11l7-7 7 7' },
  ],
  'settings': [
    { kind: 'stroke', d: 'M9 4l1-2h4l1 2 2 1 3 .4 1.6 3.5-1.6 2v2l1.6 2-1.6 3.5-3 .6-2 1-1 2h-4l-1-2-2-1-3-.6L2.4 15 4 13v-2L2.4 9 4 5.4 7 5Z M15.6 12a3.6 3.6 0 1 1-7.2 0 3.6 3.6 0 1 1 7.2 0' },
  ],
  'sheet': [
    { kind: 'stroke', d: 'M6 3h8l5 5v11q0 2-2 2H6q-2 0-2-2V5q0-2 2-2ZM13 3v4q0 2 2 2h4M8 13h7M8 17h5' },
  ],
  'shield': [
    { kind: 'stroke', d: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5zM8.5 11.5l2.4 2.5 4.6-5' },
  ],
  'side': [
    { kind: 'stroke', d: 'M6 4h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V7q0-3 3-3ZM9 4v16' },
  ],
  'sliders': [
    { kind: 'stroke', d: 'M4 6h7m6 0h3M4 12h3m6 0h7M4 18h9m6 0h1M15 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0' },
  ],
  'spark': [
    { kind: 'stroke', d: 'M13 3Q13.8 11 22 12Q13.8 13 13 21Q12 13 4 12Q12 11 13 3ZM5 3v4M3 5h4' },
  ],
  'star': [
    { kind: 'stroke', d: 'M12 2 15 8.4l7 1-5 4.8 1 7L12 18 6 21l1-6.8L2 9.4l7-1Z' },
  ],
  'sun': [
    { kind: 'stroke', d: 'M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5' },
  ],
  'swatch': [
    { kind: 'stroke', d: 'M5 18C-1 12 4 2 12 2c8 0 13 9 8 12-2 2-4 0-5 2s2 4-1 5q-5 1-9-3M7 11h.1M10 7h.1M15 7h.1M18 10h.1' },
  ],
  'task': [
    { kind: 'stroke', d: 'M20 11v2A9 9 0 1 1 14 3 M8.5 11.5l3.4 3.4L21 5' },
  ],
  'test': [
    { kind: 'stroke', d: 'M8 3h8M10 3v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M8 14h8' },
  ],
  'tile': [
    { kind: 'stroke', d: 'M4 5h5v5H4z M15 4l5 1-1 5-5-1Z M4 15h5v5H4zM15 15h5v5h-5z' },
  ],
  'time': [
    { kind: 'stroke', d: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3.5 2' },
  ],
  'tune': [
    { kind: 'stroke', d: 'M3 12h6M15 12h6M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0' },
  ],
  'undo': [
    { kind: 'stroke', d: 'M3 4v6h6M3 10q4-7 11-6c11 2 9 18-3 16q-3 0-5-2' },
  ],
  'warn': [
    { kind: 'stroke', d: 'M12 4 2 20h20L12 4zM12 10v4M12 17h.1' },
  ],
  'x': [
    { kind: 'stroke', d: 'M6 6l12 12M6 18 18 6' },
  ],
}
