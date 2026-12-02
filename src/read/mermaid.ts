// Mermaid diagrams, as github.com draws them: one chunk, loaded the first time a leaf has a
// ```mermaid block. `strict` escapes HTML in labels and turns click handlers off, so a
// diagram from someone else's repository can't run anything. Drawn in the neutral (grey)
// theme; dark modes invert it in CSS, so switching theme redraws nothing and print is light.
// A diagram's own settings (`%%{init: …}%%`) can't change these, nor add CSS: its CSS would
// land in the page, where a selector can reach past the diagram and `url()` send it away.

import mermaid from 'mermaid'

mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  theme: 'neutral',
  suppressErrorRendering: true,
  secure: [
    ...['secure', 'securityLevel', 'startOnLoad', 'maxTextSize', 'suppressErrorRendering'],
    ...['maxEdges', 'themeCSS', 'themeVariables', 'fontFamily', 'altFontFamily'],
  ],
})

let next = 0
const drawn = new Map<string, Promise<string>>()

/** Pixels on the longest side of a copied diagram, and the most a canvas may hold (Safari's limit). */
const LONG_SIDE = 4000
const MAX_PIXELS = 16_000_000

/** How much a `width` × `height` diagram is enlarged for its picture: sharp, within a canvas's limit. */
export function pictureScale(width: number, height: number): number {
  const scale = Math.max(2, LONG_SIDE / Math.max(width, height))
  return Math.min(scale, Math.sqrt(MAX_PIXELS / (width * height)))
}

/**
 * The diagram as a PNG, on white, large enough to stay sharp when pasted and zoomed. Labels are
 * drawn as SVG text, not HTML: a picture with HTML in it can't be read back from a canvas.
 */
export async function diagramPng(source: string): Promise<Blob> {
  const svg = await diagram(
    `%%{init: {"htmlLabels": false, "flowchart": {"htmlLabels": false}}}%%\n${source}`,
  )
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
  const box = (doc as unknown as SVGSVGElement).viewBox.baseVal
  const scale = pictureScale(box.width, box.height)
  const width = Math.round(box.width * scale)
  const height = Math.round(box.height * scale)
  doc.setAttribute('width', String(width))
  doc.setAttribute('height', String(height))
  doc.removeAttribute('style')
  const img = new Image()
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(doc))}`
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  // White paper under it, as the diagram is drawn (neutral theme), whatever the app's theme.
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(img, 0, 0, width, height)
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No picture'))), 'image/png'),
  )
}

/** The diagram's SVG, drawn once per source; rejects when the source isn't a diagram. */
export function diagram(source: string): Promise<string> {
  let svg = drawn.get(source)
  if (!svg) {
    svg = mermaid.render(`mermaid-${++next}`, source).then((r) => r.svg)
    drawn.set(source, svg)
  }
  return svg
}
