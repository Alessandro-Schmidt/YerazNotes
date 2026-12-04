// Shapes layout. Pure. Every node's children stand on the corners of a regular polygon
// around it (two make a line, three a triangle, four a square…), oldest first, clockwise.
// Each polygon is sized so its corners' own shapes never touch: corners stand `chord` apart,
// and a corner's shape fits in a disc of radius `extent`. Labels are never turned.

import type { Box } from '../../map/layout'
import type { Graph, GraphNode } from '../../model/graph'
import { ROOT } from '../../model/tree'

export interface ShapeNode {
  id: string
  x: number
  y: number
  r: number
  /** The disc its shape fits in: zoomed to, and hidden when too small to see. */
  b: number
  /** Label size: deeper shapes are drawn smaller. */
  font: number
  depth: number
  kind: 'core' | 'branch' | 'leaf'
  label: string
  /** The node is drawn as its icon when it has one: an image (line 2 `icon`), else its emoji. */
  image?: string
  emoji?: string
  /** The Tree it is in (its colour); the core's is null. */
  tree: string | null
}

export interface ShapesLayout {
  nodes: ShapeNode[]
  byId: Map<string, ShapeNode>
  /** One per parent: its children's polygon and the spokes to them. */
  shapes: {
    id: string
    polygon: string
    spokes: string
    width: number
    b: number
    tree: string | null
  }[]
  bounds: Box
}

const f = (v: number) => Math.round(v * 10) / 10

/** `planted`: when each leaf was planted (any sortable string); a branch takes its oldest leaf's. */
export function layoutShapes(graph: Graph, planted: ReadonlyMap<string, string>): ShapesLayout {
  const kids = (n: GraphNode) =>
    n.children.flatMap((c) => graph.nodes.get(c) ?? []).filter((c) => c.id !== n.id)

  const born = new Map<string, string>()
  const bornOf = (n: GraphNode): string => {
    let b = born.get(n.id)
    if (b !== undefined) return b
    b = [planted.get(n.id) ?? '￿', ...kids(n).map(bornOf)].reduce((a, c) => (c < a ? c : a))
    born.set(n.id, b)
    return b
  }
  const ordered = (n: GraphNode) => kids(n).sort((a, b) => (bornOf(a) < bornOf(b) ? -1 : 1))

  // Top down, each shape inside a disc of radius `b`: its children's corners on a polygon of
  // radius 0.55·b, each child's own disc as large as its neighbours leave room for. Deeper
  // shapes are smaller, labels with them: zoom in to read further down.
  const nodes: ShapeNode[] = []
  const shapes: ShapesLayout['shapes'] = []
  const place = (
    n: GraphNode,
    x: number,
    y: number,
    facing: number,
    b: number,
    depth: number,
    tree: string | null,
  ) => {
    const font = Math.min(16, b * 0.1)
    nodes.push({
      id: n.id,
      x,
      y,
      b,
      r: font * (n.image || n.icon ? 0.75 : n.kind === 'leaf' ? 0.3 : 0.38),
      font,
      depth,
      kind: depth === 0 ? 'core' : n.kind === 'branch' ? 'branch' : 'leaf',
      label: n.title,
      ...(n.image ? { image: n.image } : n.icon && { emoji: n.icon }),
      tree,
    })
    const cs = ordered(n)
    if (!cs.length) return
    const r = 0.55 * b
    const child = Math.min(0.42 * b, 0.92 * r * Math.sin(Math.PI / Math.max(2, cs.length)))
    // Corners straddle the way back to the parent, so the shape opens outward.
    const start = depth === 0 ? -Math.PI / 2 : facing + Math.PI + Math.PI / cs.length
    const corners = cs.map((_, i) => {
      const a = start + (2 * Math.PI * i) / cs.length
      return { a, x: x + r * Math.cos(a), y: y + r * Math.sin(a) }
    })
    const pts = corners.map((c) => `${f(c.x)},${f(c.y)}`)
    shapes.push({
      id: n.id,
      polygon: cs.length > 1 ? `M${pts.join('L')}${cs.length > 2 ? 'Z' : ''}` : '',
      spokes: pts.map((p) => `M${f(x)},${f(y)}L${p}`).join(''),
      width: font * 0.08,
      b,
      tree,
    })
    cs.forEach((c, i) => {
      const k = corners[i]!
      place(c, k.x, k.y, k.a, child, depth + 1, tree ?? c.id)
    })
  }
  place(graph.nodes.get(ROOT)!, 0, 0, 0, SIZE, 0, null)

  return {
    nodes,
    byId: new Map(nodes.map((n) => [n.id, n])),
    shapes,
    bounds: { x0: -SIZE, y0: -SIZE, x1: SIZE, y1: SIZE },
  }
}

/** The Family's disc radius. */
const SIZE = 1000
