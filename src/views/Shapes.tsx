// Shapes: each note's sub-notes on the corners of a regular polygon around it, oldest first,
// clockwise; labels always level, so the map reads without turning your head.

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react'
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
      // A note with sub-notes: the camera glides in until its shape fills the screen.
      return { x: n.x, y: n.y, ...(graph.nodes.get(id)?.children.length && { radius: n.b }) }
    },
    [layout, tree, graph],
  )

  // Sizes too small to see aren't drawn: each size group shows from a size on screen.
  const geometry = useRef<SVGGElement>(null)
  const scale = useRef(1)
  const onScale = useCallback((k: number) => {
    scale.current = k
    for (const g of geometry.current?.querySelectorAll<SVGGElement>('[data-b]') ?? []) {
      // The largest disc in the group, on screen.
      const px = 2 ** (Number(g.dataset.b) + 1) * k
      g.style.display = px < MIN_DISC ? 'none' : ''
      g.toggleAttribute('data-far', px < MIN_LABEL_DISC)
      // Far bigger than the screen (its smallest disc): only a faint outline, so zoomed in,
      // the shapes around don't wash the view in their colour.
      g.toggleAttribute('data-huge', px / 2 > HUGE_DISC)
    }
  }, [])
  useEffect(() => onScale(scale.current), [layout, onScale])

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
      onScale={onScale}
      onSelect={onSelect}
      onOpen={onOpen}
    >
      <Geometry ref={geometry} layout={layout} tree={tree} imageUrl={imageUrl} />
    </Canvas>
  )
}

/** On screen, in px: a shape's disc is drawn from MIN_DISC, its labels from MIN_LABEL_DISC
 *  (a label is a tenth of its disc: 5 px, drawn at 11 px at least), and from HUGE_DISC it is
 *  only outlined. */
const MIN_DISC = 12
const MIN_LABEL_DISC = 50
const HUGE_DISC = 1800

/** Groups by size: log2 of the disc. */
function bySize<T extends { b: number }>(items: T[]) {
  const groups = new Map<number, T[]>()
  for (const it of items) {
    const b = Math.floor(Math.log2(it.b))
    const group = groups.get(b)
    if (group) group.push(it)
    else groups.set(b, [it])
  }
  return [...groups]
}

const Geometry = memo(function Geometry({
  ref,
  layout,
  tree,
  imageUrl,
}: {
  ref: RefObject<SVGGElement | null>
  layout: ShapesLayout
  tree: TreeRef
  imageUrl: ViewProps['imageUrl']
}) {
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
  }, [ref, layout, imageUrl])
  const color = (id: string | null) => ({ '--tree': treeColor(tree, id) }) as CSSProperties
  return (
    <g ref={ref} className={styles.map}>
      {bySize(layout.shapes).map(([b, shapes]) => (
        <g key={b} data-b={b}>
          {shapes.map((s) => (
            <g key={s.id} style={{ ...color(s.tree), '--w': `${s.width}px` } as CSSProperties}>
              <path className={styles.spoke} d={s.spokes} />
              {s.polygon && <path className={styles.polygon} d={s.polygon} />}
            </g>
          ))}
        </g>
      ))}
      {bySize(layout.nodes).map(([b, nodes]) => (
        <g key={b} data-b={b}>
          {nodes.map((n) => (
            <g
              key={n.id}
              className={styles.node}
              data-id={n.id}
              data-kind={n.kind}
              style={
                { ...color(n.tree), '--r': `${n.r}px`, '--font': `${n.font}px` } as CSSProperties
              }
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
      ))}
    </g>
  )
})
