import { describe, expect, it } from 'vitest'
import { ROOT } from '../../model/tree'
import { layoutShapes } from './shapes'
import { engineering } from './testGraph'

const graph = engineering()
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y)

describe('layoutShapes', () => {
  it('puts every child on a regular polygon around its parent', () => {
    const layout = layoutShapes(graph, new Map())
    expect(layout.nodes).toHaveLength(graph.nodes.size)
    for (const n of graph.nodes.values()) {
      const p = layout.byId.get(n.id)!
      const ds = n.children.map((c) => dist(p, layout.byId.get(c)!))
      for (const d of ds) expect(d).toBeCloseTo(ds[0]!, 5)
    }
  })

  it('orders children clockwise by when they were planted, oldest at the top', () => {
    const trees = graph.nodes.get(ROOT)!.children
    const newestFirst = new Map(trees.map((id, i) => [id, String(1000 - i).padStart(5, '0')]))
    const layout = layoutShapes(graph, newestFirst)
    const top = layout.nodes.filter((n) => n.depth === 1).sort((a, b) => a.y - b.y)[0]!
    expect(top.id).toBe(trees.at(-1))
  })

  it('draws a note as its icon, image else emoji, the title alone beside it', () => {
    const layout = layoutShapes(graph, new Map())
    for (const n of graph.nodes.values()) {
      const s = layout.byId.get(n.id)!
      expect(s.label).toBe(n.title)
      if (n.image) expect(s.image).toBe(n.image)
      else if (n.icon) expect(s.emoji).toBe(n.icon)
      else expect(s.image ?? s.emoji).toBeUndefined()
    }
  })

  it('keeps sibling shapes apart', () => {
    const layout = layoutShapes(graph, new Map())
    const leaves = layout.nodes.filter((n) => n.depth > 0)
    for (const a of leaves)
      for (const b of leaves) if (a !== b) expect(dist(a, b)).toBeGreaterThan(8)
  })
})
