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
      const g = svgEl('g', { style: `--tree: ${treeColor(tree, n.tree)}` }, layer)
      svgEl(
        'circle',
        {
          cx: n.x,
          cy: n.y,
          r: n.r + n.font * 0.4,
          'stroke-width': n.font * 0.1,
          class: styles.halo,
        },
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
          {n.image ? (
            <image
              data-src={n.image}
              x={n.x - n.r}
              y={n.y - n.r}
              width={n.r * 2}
              height={n.r * 2}
              preserveAspectRatio="xMidYMid slice"
            />
          ) : n.emoji ? (
            <text className={styles.emoji} x={n.x} y={n.y} fontSize={n.r * 1.7}>
              {n.emoji}
            </text>
          ) : (
            <circle className={styles.dot} cx={n.x} cy={n.y} r={n.r} strokeWidth={n.r * 0.35} />
          )}
          <text
            className={styles.label}
            x={n.x + n.r + n.font * 0.35}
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
