// The insert menu (ARCHITECTURE.md §7): hold Ctrl/Cmd for one second while writing. The
// timer starts when the modifier is pressed on its own; any other key, or releasing it,
// cancels, so shortcuts like Ctrl+C never open the menu. Touch screens have no Ctrl key:
// typing / (after a space or at the start of a line) or a long press opens the same menu.

import { startCompletion } from '@codemirror/autocomplete'
import {
  Facet,
  StateEffect,
  StateField,
  type EditorState,
  type TransactionSpec,
} from '@codemirror/state'
import { EditorView, showTooltip, ViewPlugin, type Tooltip } from '@codemirror/view'
import { menu } from './menu'
import { insertDrawing } from './ink'
import { insertTable } from './tables'
import { META } from '../model/parse'
import { setupStore, shown, type InsertKind, type ListKind } from './menuSetup'

export type { InsertKind, ListKind } from './menuSetup'

/**
 * Each item's icon: 24×24 outlines in the text's colour, drawn for Yeraz (owner's request),
 * in the line style of the viewer's tools. A block of the person's own has `BLOCK_ICON`.
 */
export const INSERT_ICONS: Record<InsertKind, string> = {
  todo: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12.5l2.5 2.5L16 9.5"/>',
  ordered:
    '<path d="M10 6h10M10 12h10M10 18h10M4 4.5l1.5-1V9M3.5 14.5a1.5 1.5 0 1 1 2.6 1L3.5 19H7"/>',
  bullet:
    '<path d="M10 6h10M10 12h10M10 18h10"/><circle cx="5" cy="6" r="1.2"/><circle cx="5" cy="12" r="1.2"/><circle cx="5" cy="18" r="1.2"/>',
  mention: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M10 4v16"/>',
  code: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>',
  drawing: '<path d="M4 20l4-1 11-11-3-3L5 16l-1 4z"/><path d="M14 6l3 3"/>',
  image:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  file: '<path d="M20 11l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.5 3.5 0 0 1 5 5L10 17a2 2 0 0 1-3-3l7.5-7.5"/>',
  leaf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 11v6M9 14h6"/>',
  branch:
    '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10.5v5M9.5 13h5"/>',
  heading1: '<path d="M4 5v14M12 5v14M4 12h8M17 10l3-2v11"/>',
  heading2: '<path d="M4 5v14M12 5v14M4 12h8M16 10a2.5 2.5 0 0 1 5 .5c0 1.5-1 2.5-5 8.5h5"/>',
  heading3: '<path d="M4 5v14M12 5v14M4 12h8M16 8.5h5l-3 4a3 3 0 1 1-2.5 4.5"/>',
  quote: '<path d="M5 5v14M10 8h10M10 12h10M10 16h6"/>',
  callout: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 8v5M12 16.5v.5"/>',
  toggle: '<path d="M5 7l4 3-4 3z"/><path d="M12 10h9M9 17h12"/>',
  divider: '<path d="M3 12h18M8 6h8M8 18h8" opacity=".35"/><path d="M3 12h18"/>',
  equation: '<path d="M18 5H6l6 7-6 7h12"/>',
  diagram:
    '<rect x="3" y="4" width="7" height="5" rx="1.5"/><rect x="14" y="15" width="7" height="5" rx="1.5"/><path d="M6.5 9v4a2 2 0 0 0 2 2H14"/>',
  youtube: '<rect x="2.5" y="5" width="19" height="14" rx="4"/><path d="M10 9l5 3-5 3z"/>',
}
export const BLOCK_ICON = '<path d="M4 7l8-4 8 4-8 4zM4 12l8 4 8-4M4 17l8 4 8-4"/>'

export const HOLD_MS = 1000
const LONG_PRESS_MS = 600

/** Ctrl/Cmd pressed alone and held: `fire` after HOLD_MS, unless anything else happens. */
export function createHold(fire: () => void) {
  let timer: ReturnType<typeof setTimeout> | null = null
  const cancel = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  return {
    down(e: { key: string; repeat: boolean }) {
      if (e.key === 'Control' || e.key === 'Meta') {
        if (e.repeat && timer !== null) return
        cancel()
        timer = setTimeout(() => {
          timer = null
          fire()
        }, HOLD_MS)
      } else cancel()
    },
    up: cancel,
  }
}

const MARKER = /^(\s*)(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)?/

/** Makes the cursor's line a list item of `kind`, replacing any marker it had. */
export function listChange(state: EditorState, kind: ListKind): TransactionSpec {
  const prefix = kind === 'todo' ? '- [ ] ' : kind === 'ordered' ? '1. ' : '- '
  const line = state.doc.lineAt(state.selection.main.head)
  // Line 1 is the title: the list starts on a new line below it.
  if (line.number === 1) {
    return {
      changes: { from: line.to, insert: `\n${prefix}` },
      selection: { anchor: line.to + 1 + prefix.length },
    }
  }
  const [marker, indent] = MARKER.exec(line.text)!
  const from = line.from + indent!.length
  const to = line.from + marker.length
  const head = state.selection.main.head
  return {
    changes: { from, to, insert: prefix },
    selection: { anchor: Math.max(from + prefix.length, head + prefix.length - (to - from)) },
  }
}

/** A code block on the cursor's empty line, or below its line (and below the title's metadata). */
export function codeChange(state: EditorState): TransactionSpec {
  let line = state.doc.lineAt(state.selection.main.head)
  if (line.number === 1 && state.doc.lines > 1 && META.test(state.doc.line(2).text))
    line = state.doc.line(2)
  const empty = line.number > 2 && !line.text.trim()
  const from = empty ? line.from : line.to
  const open = empty ? '```\n' : '\n```\n'
  return {
    changes: { from, to: line.to, insert: `${open}\n${'```'}` },
    selection: { anchor: from + open.length },
    scrollIntoView: true,
  }
}

/**
 * A block of the person's own Markdown (Settings › Insert menu): in place of the cursor's empty
 * line, or on the lines below its line (and below the title's metadata); the cursor at `caret`
 * (offsets in `text`), after it by default.
 */
export function blockChange(
  state: EditorState,
  text: string,
  caret: readonly [number, number] = [text.length, text.length],
): TransactionSpec {
  let line = state.doc.lineAt(state.selection.main.head)
  if (line.number === 1 && state.doc.lines > 1 && META.test(state.doc.line(2).text))
    line = state.doc.line(2)
  const empty = line.number > 2 && !line.text.trim()
  const lead = empty ? '' : '\n'
  const from = empty ? line.from : line.to
  return {
    changes: { from, to: line.to, insert: lead + text },
    selection: { anchor: from + lead.length + caret[0], head: from + lead.length + caret[1] },
    scrollIntoView: true,
  }
}

/** Where the menu is open, and the trigger text (a typed /) to remove when an item is picked. */
interface Open {
  pos: number
  from: number
}

const openMenu = StateEffect.define<Open>()
const closeMenu = StateEffect.define<null>()

const menuState = StateField.define<Open | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(openMenu)) return e.value
      if (e.is(closeMenu)) return null
    }
    if (!value || !tr.docChanged) return value
    return { pos: tr.changes.mapPos(value.pos), from: tr.changes.mapPos(value.from, -1) }
  },
  provide: (field) =>
    showTooltip.from(field, (open): Tooltip | null =>
      open ? { pos: open.pos, above: false, create: (view) => menuDom(view, open) } : null,
    ),
})

/** What the host does for items the editor can't do alone: files, new leaves and branches. */
export type InsertHost = (kind: 'image' | 'file' | 'leaf' | 'branch', view: EditorView) => void

const insertHost = Facet.define<InsertHost, InsertHost>({
  combine: (values) => values[0] ?? (() => undefined),
})

/** Asks the page for what the editor can't do alone, such as picking an image. */
export const askHost = (view: EditorView, kind: Parameters<InsertHost>[0]) =>
  view.state.facet(insertHost)(kind, view)

function pick(
  view: EditorView,
  open: Open,
  kind: InsertKind,
  text?: string,
  caret?: readonly [number, number],
) {
  view.dispatch({ effects: closeMenu.of(null), changes: { from: open.from, to: open.pos } })
  view.focus()
  if (text !== undefined) view.dispatch(blockChange(view.state, text, caret))
  else if (kind === 'todo' || kind === 'ordered' || kind === 'bullet') {
    view.dispatch(listChange(view.state, kind))
  } else if (kind === 'mention') {
    const at = view.state.selection.main.head
    const before = at > 0 ? view.state.sliceDoc(at - 1, at) : '\n'
    const insert = /\s/.test(before) ? '@' : ' @'
    view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length } })
    startCompletion(view)
  } else if (kind === 'table') insertTable(view)
  else if (kind === 'code') view.dispatch(codeChange(view.state))
  else if (kind === 'drawing') insertDrawing(view)
  else if (kind === 'image' || kind === 'file' || kind === 'leaf' || kind === 'branch')
    askHost(view, kind)
}

function menuDom(view: EditorView, open: Open) {
  const dismiss = () => {
    if (view.state.field(menuState, false)) view.dispatch({ effects: closeMenu.of(null) })
  }
  // Read as it opens: a change in Settings shows the next time, with no editor to reload.
  const items = shown(setupStore.get()).map((e) => ({
    ...e,
    kind: e.key,
    outline: (INSERT_ICONS as Record<string, string>)[e.key] ?? BLOCK_ICON,
  }))
  const choose = (key: string) => {
    const item = items.find((i) => i.key === key)
    if (item) pick(view, open, item.key as InsertKind, item.text, item.caret)
  }
  return menu(view, 'Insert', items, choose, dismiss)
}

const openAt = (view: EditorView, from = view.state.selection.main.head) =>
  view.dispatch({ effects: openMenu.of({ pos: view.state.selection.main.head, from }) })

const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

const triggers = ViewPlugin.define((view) => {
  const hold = createHold(() => openAt(view))
  let press: ReturnType<typeof setTimeout> | null = null
  const cancelPress = () => {
    if (press !== null) clearTimeout(press)
    press = null
  }
  const listeners: [EventTarget, string, EventListener][] = [
    [view.contentDOM, 'keydown', (e) => hold.down(e as KeyboardEvent)],
    [view.contentDOM, 'keyup', () => hold.up()],
    [view.contentDOM, 'blur', () => hold.up()],
    [
      view.contentDOM,
      'touchstart',
      (e) => {
        cancelPress()
        // A long press on a link opens the link's own menu (elements.ts).
        if ((e.target as Element).closest?.('.cm-link, .cm-mention')) return
        press = setTimeout(() => openAt(view), LONG_PRESS_MS)
      },
    ],
    [view.contentDOM, 'touchmove', cancelPress],
    [view.contentDOM, 'touchend', cancelPress],
    [view.contentDOM, 'touchcancel', cancelPress],
  ]
  for (const [target, type, fn] of listeners) target.addEventListener(type, fn)
  return {
    destroy() {
      hold.up()
      cancelPress()
      for (const [target, type, fn] of listeners) target.removeEventListener(type, fn)
    },
  }
})

/** On touch screens, a / typed at the start of a word opens the menu; picking removes it. */
const slash = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== '/' || !coarse()) return false
  const before = from > 0 ? view.state.sliceDoc(from - 1, from) : '\n'
  if (!/\s/.test(before)) return false
  view.dispatch({ changes: { from, to, insert: '/' }, selection: { anchor: from + 1 } })
  openAt(view, from)
  return true
})

export const insertMenu = (host: InsertHost) => [insertHost.of(host), menuState, triggers, slash]
