// Shapes: each note's sub-notes on the corners of a regular polygon around it, oldest first,
// clockwise; labels always level, so the map reads without turning your head.

import { memo, useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { TreeRef } from '../github/graphql'
import { Canvas, svgEl } from './Canvas'
import { plantedIn, treeColor, type ViewProps } from './common'
import { layoutShapes, type ShapesLayout } from './layout/shapes'
import styles from './Shapes.module.css'

export default function Shapes({ tree, graph, selected, insets, onSelect, onOpen }: ViewProps) {
  const [planted, setPlanted] = useState<ReadonlyMap<string, string>>(new Map())
  useEffect(() => {
    let live = true
    plantedIn(tree.repo).then(
      (p) => live && setPlanted(p),
      () => {},
    )
    return () => {
      live = false
    }
  }, [tree.repo, graph])
  const layout = useMemo(() => layoutShapes(graph, planted), [graph, planted])

  const drawSelection = useCallback(
    (layer: SVGGElement, id: string) => {
      const n = layout.byId.get(id)
      if (!n) return null
      const g = svgEl('g', { style: `--tree: ${treeColor(tree, n.tree)}` }, layer)
      svgEl(
        'circle',
        { cx: n.x, cy: n.y, r: n.r * 2.2, 'stroke-width': n.r * 0.3, class: styles.halo },
        g,
      )
      return { x: n.x, y: n.y }
    },
    [layout, tree],
  )

  return (
    <Canvas
      label={`Shapes of ${graph.nodes.get('')!.title}`}
      bounds={layout.bounds}
      insets={insets}
      // Polygons of polygons grow fast: the whole Family must still fit.
      min={0.005}
      selected={selected}
      drawSelection={drawSelection}
      onSelect={onSelect}
      onOpen={onOpen}
    >
      <Geometry layout={layout} tree={tree} />
    </Canvas>
  )
}

const Geometry = memo(function Geometry({ layout, tree }: { layout: ShapesLayout; tree: TreeRef }) {
  const color = (id: string | null) => ({ '--tree': treeColor(tree, id) }) as CSSProperties
  return (
    <g className={styles.map}>
      {layout.shapes.map((s) => (
        <g key={s.id} style={color(s.tree)} strokeWidth={s.width}>
          <path className={styles.spoke} d={s.spokes} />
          {s.polygon && <path className={styles.polygon} d={s.polygon} />}
        </g>
      ))}
      {layout.nodes.map((n) => (
        <g
          key={n.id}
          className={styles.node}
          data-id={n.id}
          data-kind={n.kind}
          style={color(n.tree)}
        >
          <circle className={styles.dot} cx={n.x} cy={n.y} r={n.r} strokeWidth={n.r * 0.35} />
          <text
            className={styles.label}
            x={n.x + n.r * 1.6}
            y={n.y + n.font * 0.33}
            fontSize={n.font}
          >
            {n.label}
          </text>
        </g>
      ))}
    </g>
  )
})
