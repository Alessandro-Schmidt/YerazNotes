import type { GraphNode } from '../model/graph'
import { ROOT } from '../model/tree'
import controls from './controls.module.css'

/**
 * Dot = note, dot with a ring = note with sub-notes, ring = project (design legend). A folder
 * under a project is a note with sub-notes: there are no groups (owner's request).
 */
type Shown = Pick<GraphNode, 'kind' | 'children'> & { parent?: string | null }

function glyphKind(node: Shown): 'leaf' | 'sprout' | 'branch' | 'root' {
  if (node.kind === 'leaf') return node.children.length ? 'sprout' : 'leaf'
  if (node.kind === 'branch' && node.parent != null && node.parent !== ROOT) return 'sprout'
  return node.kind
}

export function Glyph({ node }: { node: Shown }) {
  return <span className={controls.glyph} data-kind={glyphKind(node)} aria-hidden="true" />
}
