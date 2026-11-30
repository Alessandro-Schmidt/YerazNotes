// The editor (ARCHITECTURE.md §7): CodeMirror 6 editing the leaf's Markdown text directly.
// Nothing is converted; the document in the editor is the file. Loaded on first use.

import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { classHighlighter } from '@lezer/highlight'
import { useEffect, useRef } from 'react'
import { withIcon, withMeta, type LeafMeta } from '../model/parse'
import { mark, markNow } from '../perf'
import styles from './Editor.module.css'
import { assetSource, fileSizes, livePreview, treeFiles } from './livePreview'
import { emptyHint, newLineHint, typeBesideImage } from './emptyText'
import { formatting } from './format'
import { blockDrag } from './blockDrag'
import { insertMenu, type InsertHost } from './insertMenu'
import { mentions, type MentionSource } from './mentions'
import { pasteLink } from './pasteLink'
import { steadyCaret } from './steady'
import { arrivals, receive, remote } from './arrivals'
import { toolbar } from './toolbar'
import { inkClipboard, inkHost, type InkHost } from './ink'

export interface EditorHandle {
  setIcon(icon: string | null): void
  /** Writes line 2's metadata (cover, colours) as given. */
  setMeta(meta: LeafMeta): void
  /** Inserts text at the cursor (or in place of the selection), on a line of its own when `block`, and focuses. */
  insertText(text: string, block?: boolean): void
  focus(): void
  /**
   * Takes another device's version of the text: only what differs changes, fading in and
   * out, and it isn't an edit (no onChange, no Undo). False when nothing differed.
   */
  receive(text: string): boolean
}

export interface EditorProps {
  initial: string
  /** Live preview, or the Markdown as it is. */
  source: boolean
  onChange(text: string): void
  handleRef?: React.RefObject<EditorHandle | null>
  /** Focus with the cursor at the end, as for a leaf that was just created. */
  autoFocus?: boolean
  /** Line 1 to write when the text has none and an icon or line 2 needs one (a branch's name). */
  untitled?: string | undefined
  /** The Tree's leaves, for @ mentions and their chips. */
  mentionsFrom?: MentionSource
  /** Insert menu items the page handles: images, new leaves and branches. */
  onInsert?: InsertHost
  /** Files pasted or dropped into the text. */
  onFiles?(files: File[]): void
  /** URLs for the Tree's own files, such as `assets/…` images. */
  assetUrl?(path: string): Promise<string | null>
  /** Every file path in the Tree, for a video's subtitles. */
  files?(): Iterable<string>
  /** Sizes of the Tree's own files, for attachment cards. */
  fileSize?(path: string): number | null
  /** Drawings (`.ink.svg`): reading and saving them. Without it they show as images. */
  ink?: InkHost
}

export default function Editor({
  initial,
  source,
  onChange,
  handleRef,
  autoFocus,
  untitled,
  mentionsFrom,
  onInsert,
  onFiles,
  assetUrl,
  files,
  fileSize,
  ink,
}: EditorProps) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const preview = useRef(new Compartment())
  const changed = useRef(onChange)
  const insertRef = useRef(onInsert)
  const filesRef = useRef(onFiles)
  const assetRef = useRef(assetUrl)
  const filesListRef = useRef(files)
  const sizeRef = useRef(fileSize)
  const untitledRef = useRef(untitled)
  const inkRef = useRef(ink)
  useEffect(() => {
    inkRef.current = ink
    changed.current = onChange
    insertRef.current = onInsert
    filesRef.current = onFiles
    assetRef.current = assetUrl
    filesListRef.current = files
    sizeRef.current = fileSize
    untitledRef.current = untitled
  })

  useEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initial,
        extensions: [
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          markdown({ base: markdownLanguage, codeLanguages: languages }),
          syntaxHighlighting(classHighlighter),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': 'Note text', spellcheck: 'true' }),
          emptyHint,
          newLineHint,
          typeBesideImage,
          mentionsFrom ? mentions(mentionsFrom) : [],
          insertMenu((kind, v) => insertRef.current?.(kind, v)),
          pasteLink,
          blockDrag,
          formatting,
          toolbar,
          steadyCaret,
          arrivals,
          assetSource.of(async (path) => (await assetRef.current?.(path)) ?? null),
          treeFiles.of(() => filesListRef.current?.() ?? []),
          fileSizes.of((path) => sizeRef.current?.(path) ?? null),
          ink
            ? [
                inkHost.of({
                  read: (path) => inkRef.current?.read(path) ?? Promise.resolve(null),
                  save: (path, text) => inkRef.current?.save(path, text),
                  create: () => inkRef.current!.create(),
                  bytes: async (path) => (await inkRef.current?.bytes?.(path)) ?? null,
                  write: async (path, bytes) => inkRef.current?.write?.(path, bytes),
                  taken: (path) => inkRef.current?.taken?.(path) ?? false,
                }),
                inkClipboard,
              ]
            : [],
          EditorView.domEventHandlers({
            keydown() {
              markNow('keystroke')
              return false
            },
            paste(event) {
              const files = [...(event.clipboardData?.files ?? [])]
              if (!files.length || !filesRef.current) return false
              event.preventDefault()
              filesRef.current(files)
              return true
            },
            drop(event, v) {
              const files = [...(event.dataTransfer?.files ?? [])]
              if (!files.length || !filesRef.current) return false
              event.preventDefault()
              const at = v.posAtCoords({ x: event.clientX, y: event.clientY })
              if (at !== null) v.dispatch({ selection: { anchor: at } })
              filesRef.current(files)
              return true
            },
          }),
          preview.current.of(source ? [] : livePreview),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged) return
            if (u.transactions.every((t) => !t.docChanged || t.annotation(remote))) return
            changed.current(u.state.doc.toString())
            markNow('keystroke-done')
          }),
        ],
      }),
    })
    view.current = editor
    mark('editor-painted')
    if (autoFocus) {
      editor.focus()
      editor.dispatch({ selection: { anchor: editor.state.doc.length } })
    }
    return () => {
      editor.destroy()
      view.current = null
    }
    // The editor is made once per leaf; the parent remounts it for another leaf.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    view.current?.dispatch({ effects: preview.current.reconfigure(source ? [] : livePreview) })
  }, [source])

  useEffect(() => {
    if (!handleRef) return
    /**
     * Rewrites the text as one change covering only what differs (lines 1 and 2 here),
     * unfiltered: metaLine keeps typing out of line 2, not the header's own controls.
     */
    const rewrite = (edit: (text: string) => string) => {
      const v = view.current
      if (!v) return
      const text = v.state.doc.toString()
      const next = edit(text)
      let from = 0
      while (from < text.length && text[from] === next[from]) from++
      let end = 0
      while (
        end < text.length - from &&
        end < next.length - from &&
        text[text.length - 1 - end] === next[next.length - 1 - end]
      )
        end++
      v.dispatch({
        changes: { from, to: text.length - end, insert: next.slice(from, next.length - end) },
        filter: false,
      })
    }
    handleRef.current = {
      setIcon: (icon) => rewrite((text) => withIcon(text, icon, untitledRef.current)),
      setMeta: (meta) => rewrite((text) => withMeta(text, meta, untitledRef.current)),
      insertText(text, block) {
        const v = view.current
        if (!v) return
        const { from, to, head } = v.state.selection.main
        // A selection is replaced, as an image is by "Replace image" in its ⋯ menu.
        if (from !== to) {
          v.dispatch({
            changes: { from, to, insert: text },
            selection: { anchor: from + text.length },
          })
          return v.focus()
        }
        const line = v.state.doc.lineAt(head)
        const insert = block
          ? `${head > line.from ? '\n' : ''}${text}${head < line.to ? '\n' : ''}`
          : text
        v.dispatch({
          changes: { from: head, insert },
          selection: { anchor: head + insert.length },
          scrollIntoView: true,
        })
        v.focus()
      },
      focus: () => view.current?.focus(),
      receive: (text) => (view.current ? receive(view.current, text) : false),
    }
  }, [handleRef])

  return <div ref={host} className={styles.editor} data-source={source || undefined} />
}
