/** Project file-tree projection for the creative workbench. */

/** One folder or file node in a creative project tree. */
export interface CreativeFileTreeEntry {
  /** Last path segment shown for this entry. */
  readonly name: string
  /** Full slash-separated path of this entry. */
  readonly path: string
  /** Child entries when this node is a folder; empty for a file. */
  readonly children: readonly CreativeFileTreeEntry[]
}

interface MutableNode {
  readonly name: string
  readonly path: string
  readonly children: Map<string, MutableNode>
}

function toEntries(children: Map<string, MutableNode>): CreativeFileTreeEntry[] {
  return [...children.values()]
    .sort((left, right) => left.name.localeCompare(right.name))
    .map(node => ({ name: node.name, path: node.path, children: toEntries(node.children) }))
}

/**
 * Build a sorted folder tree from flat slash-separated project paths. Empty
 * segments are ignored; a path that is both a file and a folder renders as a
 * folder (its children win).
 * @param paths - file paths such as `SKILL.md` or `samples/input.md`.
 * @returns root entries sorted by name.
 */
export function buildCreativeFileTree(paths: readonly string[]): readonly CreativeFileTreeEntry[] {
  const root = new Map<string, MutableNode>()
  for (const path of paths) {
    const parts = path.split('/').filter(part => part !== '')
    let children = root
    let prefix = ''
    for (const part of parts) {
      prefix = prefix === '' ? part : `${prefix}/${part}`
      let node = children.get(part)
      if (node === undefined) {
        node = { name: part, path: prefix, children: new Map() }
        children.set(part, node)
      }
      children = node.children
    }
  }
  return toEntries(root)
}
