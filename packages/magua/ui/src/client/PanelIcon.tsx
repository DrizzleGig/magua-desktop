/** Sidebar glyph for the Magua panel entry: the author's black-and-white character mark. */
import { MAGUA_MARK } from './magua-mark.ts'

export function PanelIcon() {
  return <img src={MAGUA_MARK} alt="" width={18} height={18} draggable={false} />
}
