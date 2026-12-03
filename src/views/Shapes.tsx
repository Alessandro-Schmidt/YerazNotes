// Shapes: each note's sub-notes on the corners of a regular polygon around it, oldest first,
// clockwise; labels always level, so the map reads without turning your head.

import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { TreeRef } from '../github/graphql'
import { Canvas, svgEl } from './Canvas'
import { plantedIn, treeColor, type ViewProps } from './common'
import { layoutShapes, type ShapesLayout } from './layout/shapes'
import styles from './Shapes.module.css'

export default function Shapes({
  tree,
  graph,
  selected,
  insets,
  onSelect,
  onOpen,
  imageUrl,
}: ViewProps) {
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
      const g = svgEl('g', { style: `--tree: ${treeColor(tree, n.tree)}; --r: ${n.r}px` }, layer)
      svgEl('circle', { cx: n.x, cy: n.y, class: styles.halo }, g)
      return { x: n.x, y: n.y }
    },
    [layout, tree],
  )

  return (
    <Canvas
      label={`Shapes of ${graph.nodes.get('')!.title}`}
      bounds={layout.bounds}
      insets={insets}
      // Polygons of polygons: the whole Family fits, and zooming in goes on down to the
      // deepest note (each level is a few times smaller than its parent).
      min={0.005}
      max={1e6}
      selected={selected}
      drawSelection={drawSelection}
      onSelect={onSelect}
      onOpen={onOpen}
    >
      <Geometry layout={layout} tree={tree} imageUrl={imageUrl} />
    </Canvas>
  )
}

const Geometry = memo(function Geometry({
  layout,
  tree,
  imageUrl,
}: {
  layout: ShapesLayout
  tree: TreeRef
  imageUrl: ViewProps['imageUrl']
}) {
  const ref = useRef<SVGGElement>(null)
  // Image icons' addresses arrive after drawing (private files through the blob cache).
  useEffect(() => {
    if (!imageUrl) return
    let live = true
    for (const el of ref.current!.querySelectorAll<SVGImageElement>('image[data-src]')) {
      const id = el.closest('[data-id]')!.getAttribute('data-id')!
      void imageUrl(id, el.dataset.src!).then((url) => live && url && el.setAttribute('href', url))
    }
    return () => {
      live = false
    }
  }, [layout, imageUrl])
  const color = (id: string | null) => ({ '--tree': treeColor(tree, id) }) as CSSProperties
  return (
    <g ref={ref} className={styles.map}>
      {layout.shapes.map((s) => (
        <g key={s.id} style={{ ...color(s.tree), '--w': `${s.width}px` } as CSSProperties}>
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
          style={{ ...color(n.tree), '--r': `${n.r}px`, '--font': `${n.font}px` } as CSSProperties}
        >
          {n.image ? (
            <image
              className={styles.image}
              data-src={n.image}
              x={n.x}
              y={n.y}
              preserveAspectRatio="xMidYMid slice"
            />
          ) : n.emoji ? (
            <text className={styles.emoji} x={n.x} y={n.y}>
              {n.emoji}
            </text>
          ) : (
            <circle className={styles.dot} cx={n.x} cy={n.y} />
          )}
          <text className={styles.label} x={n.x} y={n.y}>
            {n.label}
          </text>
        </g>
      ))}
    </g>
  )
})
