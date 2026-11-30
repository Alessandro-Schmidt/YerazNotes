// A leaf, editable wherever it is shown: the Peek over the map, its full page, the phone's
// sheet (ARCHITECTURE.md §7). Cover, icon and colours above the text; the text is the file.
// A branch's text (its folder's README.md) is written here too, without a look of its own.

import {
  lazy,
  Suspense,
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { fileUrl, inFamily } from '../github/graphql'
import { iconImage, textFile, threadEnd, type Graph, type GraphNode } from '../model/graph'
import { ARRIVAL_MS } from '../model/diff'
import { parseLeaf, parseMeta, repairHeader, type LeafMeta, type ParsedLeaf } from '../model/parse'
import { Cover } from '../read/LeafLook'
import { mentionLink } from '../model/links'
import { session, useSession } from '../store/session'
import controls from '../ui/controls.module.css'
import { Icon } from '../ui/icons'
import { treeHref } from '../ui/paths'
import { ROOT } from '../model/tree'
import { planBranchText, planNewLeaf } from '../sync/structure'
import { isLocal } from '../sync/overlay'
import { parentFor, StructureDialog, type StructureAction } from '../ui/StructureDialogs'
import { focusFirst, menuKeys } from '../ui/menuKeys'
import { attach, attachmentMarkdown } from './attach'
import type { EditorHandle } from './Editor'
import styles from './LeafEditor.module.css'
import { EditableCover, IconMover } from './EditableCover'
import { iconFocus, iconShape } from '../read/cover'
import { IconPicker } from './IconPicker'
import type { InsertHost } from './insertMenu'
import type { InkHost } from './ink'
import { assetPath } from '../sync/assets'
import type { MentionLeaf, MentionSource } from './mentions'

// CodeMirror is its own chunk: it loads the first time a leaf is shown (ARCHITECTURE.md §11).
const loadEditor = () => import('./Editor')
const Editor = lazy(loadEditor)
/** Starts loading the editor before a leaf is shown, so showing one doesn't wait for it. */
export const preloadEditor = () => void loadEditor()

/** Edits reach this device's storage after this much quiet; commits follow the autosave. */
const LOCAL_SAVE_MS = 500

export function LeafEditor({
  repo,
  path,
  source,
  autoFocus,
  onOpen,
}: {
  repo: string
  path: string
  /** Show the Markdown as it is, instead of the live preview. */
  source: boolean
  /** Put the cursor below the title, to start writing: the leaf was just created. */
  autoFocus?: boolean | undefined
  /** Opens another leaf: an @ mention was clicked. */
  onOpen(id: string): void
}) {
  const key = repo.toLowerCase()
  const tree = useSession((s) => s.trees.find((t) => t.repo.toLowerCase() === key))
  const data = useSession((s) => s.data[key])
  const node = data?.graph?.nodes.get(path)
  // The branch whose text this is, if it is a README.md rather than a leaf.
  const owner = data?.graph ? threadEnd(data.graph, path) : null
  const branch = owner !== null && owner !== path ? data!.graph!.nodes.get(owner)! : null
  // A template (Settings › Templates) is edited here too: its look is a leaf's, off the map.
  const template = data?.graph?.templates.find((t) => t.path === path)
  const [text, setText] = useState<{ path: string; text: string } | null>(null)
  const handle = useRef<EditorHandle | null>(null)

  // @ mentions read the newest graph on use, so the editor is never rebuilt for it.
  const graphRef = useRef(data?.graph)
  const openRef = useRef(onOpen)
  useEffect(() => {
    graphRef.current = data?.graph
    openRef.current = onOpen
  })
  const mentionsFrom = useMemo<MentionSource>(() => {
    const asLeaf = (n: GraphNode): MentionLeaf => ({ path: n.id, title: n.title, icon: n.icon })
    /** A leaf, branch or Tree to link to: its file (a branch's README.md), `url` from another Family. */
    const linkable = (graph: Graph, url: (file: string) => string | null, where?: string) =>
      [...graph.nodes.values()].flatMap((n): MentionLeaf[] => {
        const file = n.kind === 'leaf' || n.kind === 'branch' ? textFile(graph, n.id) : null
        const to = file && url(file)
        if (!to || file === path) return []
        const kind = n.kind === 'branch' ? (n.parent === ROOT ? 'Project' : 'Group') : undefined
        const detail = [where, kind].filter(Boolean).join(' · ') || undefined
        return [{ path: to, title: n.title, icon: n.icon, detail }]
      })
    return {
      // Everything here, then every other Family's leaves, branches and Trees, and the Families.
      leaves: () => {
        const { trees, data, open } = session.getState()
        const others = trees.filter((t) => t.repo.toLowerCase() !== repo.toLowerCase())
        for (const t of others) if (!data[t.repo.toLowerCase()]) void open(t.repo)
        return [
          ...(graphRef.current ? linkable(graphRef.current, (f) => f) : []),
          ...others.flatMap((t) => {
            const graph = data[t.repo.toLowerCase()]?.graph
            if (!graph || t.folder !== undefined) return []
            return [
              {
                path: `https://github.com/${t.repo}`,
                title: t.title,
                icon: null,
                detail: 'Family',
              },
              ...linkable(graph, (f) => fileUrl(t, f), t.title),
            ]
          }),
        ]
      },
      // A link to a branch's README.md is a mention of the branch, and opens it.
      leaf: (id) => {
        const graph = graphRef.current
        const end = graph ? threadEnd(graph, id) : null
        const n = end === null ? undefined : graph!.nodes.get(end)
        return n ? asLeaf(n) : null
      },
      open: (id) => openRef.current(id),
      // A template is nowhere on the map: a leaf mentioned from it is made at the root.
      // A group's text (its README.md) counts as the group: new notes from it go in it.
      here: () => {
        const graph = graphRef.current
        return graph && (graph.nodes.has(path) || threadEnd(graph, path) !== null) ? path : ''
      },
      // A name no note has yet: written now, as a sub-note of this one (a branch's: in it).
      create: (title) => {
        const graph = graphRef.current!
        const change = planNewLeaf(graph, threadEnd(graph, path) ?? path, title)
        void session.getState().apply(repo, [change])
        return change.path
      },
      // Dragged text dropped on a chip: at the end of that leaf, as a paragraph of its own.
      append: async (id, text) => {
        const { getState } = session
        const current = await getState().textOf(repo, id)
        const joined = `${current.replace(/\s+$/, '')}\n\n${text.trim()}\n`
        await getState().apply(repo, [{ path: id, text: joined }])
      },
      tree: (other) => {
        const t = session.getState().trees.find((t) => t.repo.toLowerCase() === other.toLowerCase())
        if (!t) return null
        // A path in the repository, as that Family's node: inside its `root`, a branch by its README.md.
        const node = (file: string) => {
          const inside = inFamily(t, file) ?? file
          const graph = session.getState().data[t.repo.toLowerCase()]?.graph
          return (graph && threadEnd(graph, inside)) ?? inside
        }
        return { title: t.title, href: `#${treeHref(t.repo)}`, node }
      },
    }
  }, [path, repo])

  // Insert menu items handled here. A new leaf or branch also gets a mention.
  const [action, setAction] = useState<StructureAction | null>(null)
  const filePicker = useRef<HTMLInputElement>(null)
  const onInsert: InsertHost = (kind) => {
    const graph = graphRef.current
    if ((kind === 'image' || kind === 'file') && filePicker.current) {
      filePicker.current.accept = kind === 'image' ? 'image/*' : ''
      filePicker.current.click()
    } else if (kind === 'leaf')
      setAction({ kind: 'new-leaf', parent: branch?.id ?? (node ? path : ROOT) })
    else if (kind === 'branch' && graph)
      setAction({
        kind: 'new-branch',
        parent: parentFor(graph, branch?.id ?? (node ? path : ROOT)),
      })
  }

  // Files, picked, pasted or dropped: saved in assets/ and linked where the cursor is.
  const saveFile = (file: File) =>
    attach(file, {
      taken: (p) => session.getState().files(repo).includes(p),
      save: (p, bytes) => session.getState().apply(repo, [{ path: p, text: bytes }]),
      ask: (message) => window.confirm(message),
      tell: (message) => window.alert(message),
    })
  const addFiles = async (files: File[]) => {
    for (const file of files) {
      const added = await saveFile(file)
      if (added)
        handle.current?.insertText(attachmentMarkdown(file.name, added.path, added.image), true)
    }
  }

  // The leaf's look (line 2): cover and colours. Shown at once, written to the text.
  const [look, setLook] = useState<LeafMeta | null>(null)
  // A branch's look is its text's (README.md): the graph gives it to the branch.
  const owned = branch ?? node ?? template
  const meta = look ?? owned?.meta ?? null
  const changeLook = (update: (meta: LeafMeta) => LeafMeta) => {
    const next = update(meta ?? {})
    setLook(next)
    handle.current?.setMeta(next)
  }
  const coverPicker = useRef<HTMLInputElement>(null)
  const iconFile = useRef<HTMLInputElement>(null)
  const [repositioning, setRepositioning] = useState(false)
  const [movingIcon, setMovingIcon] = useState(false)
  const [picking, setPicking] = useState(false)
  /** One icon at a time: an emoji (line 1) or an image (line 2's `icon`). */
  const setEmoji = (icon: string | null) => {
    if (iconImage(meta)) changeLook(withoutImageIcon)
    handle.current?.setIcon(icon)
  }
  const image = iconImage(meta)
  const closePicker = useCallback(() => setPicking(false), [])
  /** An emoji or an image: in "Add icon", or in the icon's own menu once there is one. */
  const iconChoices = (
    <>
      <button type="button" role="menuitem" onClick={() => setPicking(true)} data-icon-trigger="">
        Choose an emoji
      </button>
      <button type="button" role="menuitem" onClick={() => iconFile.current?.click()}>
        Upload an image
      </button>
    </>
  )
  const assetUrl = useCallback((p: string) => session.getState().assetUrl(repo, p), [repo])
  // Drawings (development-plan.md M5): pending files in assets/, like images.
  const ink = useMemo<InkHost>(
    () => ({
      read: async (p) => {
        const bytes = await session.getState().fileBytes(repo, p)
        return bytes ? new TextDecoder().decode(bytes) : null
      },
      save: (p, text) =>
        void session.getState().apply(repo, [{ path: p, text: new TextEncoder().encode(text) }]),
      create: () =>
        assetPath('drawing', 'ink.svg', new Date(), (p) =>
          session.getState().files(repo).includes(p),
        ),
      // Images turned and marked up in the viewer (M6).
      bytes: (p) => session.getState().fileBytes(repo, p),
      write: (p, bytes) => session.getState().apply(repo, [{ path: p, text: bytes }]),
      taken: (p) => session.getState().files(repo).includes(p),
    }),
    [repo],
  )
  const mentionCreated = (id: string | undefined) => {
    setAction(null)
    const created = id && session.getState().data[key]?.graph?.nodes.get(id)
    if (created) handle.current?.insertText(mentionLink(created.title, created.id))
    else handle.current?.focus()
  }

  // The version of the text the editor holds (its sha, as committed), and the text itself.
  const committed = (branch ?? node)?.sha ?? null
  const shown = useRef<{ text: string; sha: string | null }>({ text: '', sha: null })
  // The cover and the icon, when another device changed them: fading in (a count, to start
  // the fade again) and the old ones fading out.
  const [fresh, setFresh] = useState({ cover: 0, icon: 0 })
  const [gone, setGone] = useState<{ cover?: LeafMeta; icon?: ParsedLook } | null>(null)

  useEffect(() => {
    let live = true
    // A branch's text that doesn't exist yet starts from its heading; the first save creates it.
    const graph = session.getState().data[key]?.graph
    const end = graph ? threadEnd(graph, path) : null
    const unwritten = graph && end !== null && end !== path && !graph.nodes.get(end)?.sha
    void Promise.resolve(
      unwritten ? planBranchText(graph, end).text : session.getState().textOf(repo, path),
    )
      .then((t) => {
        if (!live) return
        // A header damaged before shows repaired, and the next save writes the repair.
        const repaired = repairHeader(t)
        if (repaired !== t) setLook(parseLeaf(repaired).meta)
        shown.current = { text: repaired, sha: null }
        setText({ path, text: repaired })
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [repo, key, path])

  // Typing: the text goes to this device after a short pause; leaving the leaf commits it.
  const pending = useRef<{ text: string; timer: number } | null>(null)
  const saveLocally = () => {
    const p = pending.current
    if (!p) return Promise.resolve()
    window.clearTimeout(p.timer)
    pending.current = null
    return session.getState().apply(repo, [{ path, text: p.text }])
  }
  const saveRef = useRef(saveLocally)
  useEffect(() => {
    saveRef.current = saveLocally
  })

  // The note changed on another device (a Refresh, or any pull, brought a new version):
  // the open note takes only what differs, fading it in and out, without closing it.
  // A version from this device's own edits (a local sha) is the text already shown.
  useEffect(() => {
    if (!committed || isLocal(committed) || text?.path !== path) return
    if (shown.current.sha === null) shown.current.sha = committed
    if (shown.current.sha === committed) return
    let live = true
    void (async () => {
      // Keystrokes not yet written here go first, so the text read back includes them.
      await saveRef.current()
      const next = repairHeader(await session.getState().textOf(repo, path))
      // Typing meanwhile wins: its commit merges, and the merged version comes back here.
      if (!live || pending.current || !handle.current) return
      const before = shown.current.text
      shown.current = { text: next, sha: committed }
      if (!handle.current.receive(next)) return
      const [was, now] = [lookOf(before), lookOf(next)]
      setLook(now.meta ?? {})
      const coverOf = (m: LeafMeta | null) =>
        JSON.stringify([m?.cover, m?.coverPosition, m?.coverAspect])
      const iconOf = (l: ParsedLook) =>
        JSON.stringify([l.icon, iconImage(l.meta), l.meta?.iconShape, l.meta?.iconFocus])
      const cover = coverOf(was.meta) !== coverOf(now.meta)
      const icon = iconOf(was) !== iconOf(now)
      if (!cover && !icon) return
      setFresh((f) => ({
        cover: f.cover + (cover && now.meta?.cover ? 1 : 0),
        icon: f.icon + (icon && (now.icon || iconImage(now.meta)) ? 1 : 0),
      }))
      const leaving = {
        ...(cover && was.meta?.cover ? { cover: was.meta } : {}),
        ...(icon && (was.icon || iconImage(was.meta)) ? { icon: was } : {}),
      }
      if (leaving.cover || leaving.icon) {
        setGone(leaving)
        window.setTimeout(() => setGone(null), ARRIVAL_MS)
      }
    })()
    return () => {
      live = false
    }
  }, [committed, text?.path, path, repo])
  useEffect(
    () => () => {
      void saveRef.current().then(() => session.getState().flush(repo))
    },
    [repo, path],
  )

  // Ctrl/Cmd+S and hiding the app commit everything on screen, including the last
  // keystrokes not yet written locally. Handled here first; App's listener covers the rest.
  useEffect(() => {
    const commitNow = () => void saveRef.current().then(() => session.getState().flush(repo))
    const onKey = (e: KeyboardEvent) => {
      if (!((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's')) return
      e.preventDefault()
      e.stopPropagation()
      commitNow()
    }
    const onHidden = () => document.visibilityState === 'hidden' && commitNow()
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('visibilitychange', onHidden)
    }
  }, [repo])

  const onChange = (next: string) => {
    shown.current = { ...shown.current, text: next }
    // The look follows the text, so Undo of a header change shows (and keeps) the undone line 2.
    setLook(parseMeta(secondLine(next)) ?? {})
    if (pending.current) window.clearTimeout(pending.current.timer)
    pending.current = {
      text: next,
      timer: window.setTimeout(() => void saveRef.current(), LOCAL_SAVE_MS),
    }
  }

  // Line 2's `iconInline`: the icon on the title's line, beside it (a branch's: beside its name).
  const inline = meta?.iconInline === true
  const shape = iconShape(meta)
  const focus = iconFocus(meta)
  // The title starts after the icon: an image's frame is this wide for its height (the CSS).
  const [w, h] = shape.aspect.split(' / ').map(Number)
  const ratio = w! / h!
  /** A choice that sets one line-2 field, or removes it for the usual look. */
  const choose = (key: string, value: unknown) =>
    changeLook((m) => {
      const rest = { ...m }
      delete rest[key]
      return value === undefined ? rest : { ...rest, [key]: value }
    })
  const iconRow = (owned?.icon || image) && (
    <div
      key={`icon ${fresh.icon}`}
      className={styles.iconRow}
      data-arrived={fresh.icon ? '' : undefined}
      data-position={inline ? 'left' : iconPlace(meta)}
      data-inline={inline ? '' : undefined}
      // Over the cover's lower edge; not while the cover is being moved.
      data-over-cover={meta?.cover && !repositioning && !inline ? '' : undefined}
    >
      {movingIcon && image ? (
        <IconMover
          repo={repo}
          src={image}
          meta={meta}
          onSave={(iconFocus) => {
            choose('iconFocus', iconFocus)
            setMovingIcon(false)
          }}
          onCancel={() => setMovingIcon(false)}
        />
      ) : (
        // The icon's choices open from the icon itself (owner's request).
        <Menu
          label={image ? 'Change icon (an image)' : `Change icon ${owned?.icon}`}
          className={styles.iconButton}
          iconTrigger
          trigger={
            image ? (
              <Cover
                repo={repo}
                src={image}
                x={focus[0]}
                position={focus[1]}
                aspect={shape.aspect}
                radius={shape.radius}
                className={styles.iconImage}
                loading="lazy"
                fetchPriority="auto"
              />
            ) : (
              <span className={styles.icon}>{owned?.icon}</span>
            )
          }
        >
          {iconChoices}
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={inline}
            onClick={() => choose('iconInline', inline ? undefined : true)}
          >
            Beside the title
          </button>
          {!inline && (
            <>
              <span className={styles.menuLabel} role="presentation">
                Position
              </span>
              {PLACES.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={iconPlace(meta) === id}
                  onClick={() => choose('iconPosition', id === 'left' ? undefined : id)}
                >
                  {label}
                </button>
              ))}
            </>
          )}
          {image && (
            <>
              <span className={styles.menuLabel} role="presentation">
                Shape
              </span>
              {SHAPES.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={(meta?.iconShape ?? 'circle') === id}
                  onClick={() => choose('iconShape', id === 'circle' ? undefined : id)}
                >
                  {label}
                </button>
              ))}
              <button type="button" role="menuitem" onClick={() => setMovingIcon(true)}>
                Reposition
              </button>
            </>
          )}
          <button
            type="button"
            role="menuitem"
            data-danger=""
            onClick={() => {
              changeLook(withoutImageIcon)
              handle.current?.setIcon(null)
            }}
          >
            Remove icon
          </button>
        </Menu>
      )}
    </div>
  )

  if (text?.path !== path) return <div className={styles.loading} aria-busy="true" />
  return (
    <div className={styles.leaf} data-leaf="">
      {gone?.cover && (
        <div className={styles.departed} aria-hidden="true" inert>
          <div>
            <EditableCover
              repo={repo}
              meta={gone.cover}
              moving={false}
              onSave={() => {}}
              onCancel={() => {}}
            />
          </div>
        </div>
      )}
      {meta?.cover !== undefined && !repositioning ? (
        <div key={`cover ${fresh.cover}`} data-arrived={fresh.cover ? '' : undefined}>
          {/* The cover's choices open from the cover itself (owner's request), as the icon's do. */}
          <Menu
            label="Change cover"
            className={styles.coverButton}
            trigger={
              <EditableCover
                repo={repo}
                meta={meta}
                moving={false}
                onSave={() => {}}
                onCancel={() => {}}
              />
            }
          >
            <CoverChoices
              meta={meta}
              onChange={changeLook}
              onCover={() => coverPicker.current?.click()}
              onReposition={() => setRepositioning(true)}
            />
          </Menu>
        </div>
      ) : (
        <EditableCover
          key={`${path} ${repositioning}`}
          repo={repo}
          meta={meta}
          moving={repositioning}
          onSave={(coverPosition) => {
            changeLook((m) => ({ ...m, coverPosition }))
            setRepositioning(false)
          }}
          onCancel={() => setRepositioning(false)}
        />
      )}
      {/* The header's controls change the editor's text, so they appear with it. */}
      <Suspense fallback={<div className={styles.loading} aria-busy="true" />}>
        <div className={styles.header}>
          {gone?.icon && <GoneIcon repo={repo} look={gone.icon} />}
          {!inline && iconRow}
          <LeafStyle
            meta={meta}
            iconChoices={owned?.icon || image ? null : iconChoices}
            onCover={() => coverPicker.current?.click()}
          />
          {picking && (
            <IconPicker
              removable={!!(owned?.icon || image)}
              onPick={setEmoji}
              onClose={closePicker}
            />
          )}
        </div>
        <input
          ref={iconFile}
          type="file"
          accept="image/*"
          hidden
          aria-label="Choose an icon image"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file)
              void saveFile(file).then((added) => {
                if (!added?.image) return
                // An image replaces the emoji: one icon at a time.
                handle.current?.setIcon(null)
                changeLook((m) => ({ ...m, icon: `/${added.path}` }))
              })
          }}
        />
        <input
          ref={coverPicker}
          type="file"
          accept="image/*"
          hidden
          aria-label="Choose a cover image"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file)
              void saveFile(file).then(
                (added) =>
                  // A new picture starts centred.
                  added?.image &&
                  changeLook((m) => ({ ...withoutCover(m), cover: `/${added.path}` })),
              )
          }}
        />
        <div
          className={styles.body}
          data-icon-inline={inline ? '' : undefined}
          data-icon-image={inline && image ? '' : undefined}
          style={inline && image ? ({ '--icon-ratio': ratio } as CSSProperties) : undefined}
        >
          {inline && iconRow}
          <Editor
            initial={text.text}
            source={source}
            onChange={onChange}
            handleRef={handle}
            mentionsFrom={mentionsFrom}
            onInsert={onInsert}
            onFiles={(files) => void addFiles(files)}
            assetUrl={assetUrl}
            ink={ink}
            files={() => session.getState().files(repo)}
            fileSize={(p) => session.getState().fileSize(repo, p)}
            autoFocus={autoFocus}
            untitled={branch?.title}
          />
        </div>
      </Suspense>
      {/* Images or any file: onInsert sets what it accepts. */}
      <input
        ref={filePicker}
        type="file"
        multiple
        hidden
        aria-label="Add files"
        onChange={(e) => {
          void addFiles([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />
      {action && tree && data?.graph && (
        <StructureDialog
          tree={tree}
          graph={data.graph}
          action={action}
          onDone={({ edit }) => mentionCreated(edit)}
          onClose={() => mentionCreated(undefined)}
        />
      )}
    </div>
  )
}

/** An icon another device took away, fading out where it was. */
function GoneIcon({ repo, look }: { repo: string; look: ParsedLook }) {
  const image = iconImage(look.meta)
  const shape = iconShape(look.meta)
  const focus = iconFocus(look.meta)
  return (
    <div className={styles.departed} aria-hidden="true" inert>
      <div className={styles.iconRow} data-position={iconPlace(look.meta)}>
        {image ? (
          <Cover
            repo={repo}
            src={image}
            x={focus[0]}
            position={focus[1]}
            aspect={shape.aspect}
            radius={shape.radius}
            className={styles.iconImage}
            loading="lazy"
            fetchPriority="auto"
          />
        ) : (
          <span className={styles.icon}>{look.icon}</span>
        )}
      </div>
    </div>
  )
}

/** A text's icon (line 1's emoji) and look (line 2). */
type ParsedLook = Pick<ParsedLeaf, 'icon' | 'meta'>
function lookOf(text: string): ParsedLook {
  const { icon, meta } = parseLeaf(text)
  return { icon, meta }
}

/** Line 2 of a text, without parsing the rest of it. */
function secondLine(text: string): string | undefined {
  const start = text.indexOf('\n')
  if (start < 0) return undefined
  const end = text.indexOf('\n', start + 1)
  return text.slice(start + 1, end < 0 ? undefined : end)
}

/** Line 2 without the cover and its position. */
function withoutCover(meta: LeafMeta): LeafMeta {
  const rest = { ...meta }
  delete rest.cover
  delete rest.coverPosition
  return rest
}

/** Line 2 without an image icon or its place. */
function withoutImageIcon(meta: LeafMeta): LeafMeta {
  const rest = { ...meta }
  delete rest.icon
  delete rest.iconPosition
  delete rest.iconShape
  delete rest.iconFocus
  return rest
}

const SHAPES = [
  ['circle', 'Circle'],
  ['rounded', 'Rounded'],
  ['square', 'Square'],
  ['3:2', 'Wide'],
  ['2:3', 'Tall'],
] as const

const COVER_FORMATS = [
  ['slim', 'Slim'],
  ['default', 'Default'],
  ['tall', 'Tall'],
] as const

const PLACES = [
  ['left', 'Left'],
  ['center', 'Centre'],
  ['right', 'Right'],
] as const
type Place = (typeof PLACES)[number][0]
/** Where the icon sits over the cover (line 2 `iconPosition`); on the left unless chosen. */
const iconPlace = (meta: LeafMeta | null): Place =>
  PLACES.some(([id]) => id === meta?.iconPosition) ? (meta!.iconPosition as Place) : 'left'

/**
 * Add icon and Add cover: once there, each opens its choices from itself. On a phone the
 * buttons are icons alone.
 */
function LeafStyle({
  meta,
  iconChoices,
  onCover,
}: {
  meta: LeafMeta | null
  /** "Add icon" and its choices; null once the leaf has an icon, whose own menu has them. */
  iconChoices: React.ReactNode
  onCover(): void
}) {
  return (
    <div className={styles.look}>
      {iconChoices && (
        <Menu label="Add icon" icon={<Icon name="face" size={18} />}>
          {iconChoices}
        </Menu>
      )}
      {meta?.cover === undefined && (
        <button
          type="button"
          className={`${controls.ghost} ${styles.lookButton}`}
          aria-label="Add cover"
          onClick={onCover}
        >
          <Icon name="image" size={18} />
          <span className={styles.word}>Add cover</span>
        </button>
      )}
    </div>
  )
}

/** A cover's choices, opened from the cover itself (as the icon's are). */
function CoverChoices({
  meta,
  onChange,
  onCover,
  onReposition,
}: {
  meta: LeafMeta
  onChange(update: (meta: LeafMeta) => LeafMeta): void
  onCover(): void
  onReposition(): void
}) {
  return (
    <>
      <button type="button" role="menuitem" onClick={onCover}>
        Upload an image
      </button>
      {typeof meta.cover === 'string' && (
        <button type="button" role="menuitem" onClick={onReposition}>
          Reposition
        </button>
      )}
      <span className={styles.menuLabel} role="presentation">
        Format
      </span>
      {COVER_FORMATS.map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="menuitemradio"
          aria-checked={(meta.coverAspect ?? 'default') === id}
          onClick={() =>
            onChange((m) => {
              const rest = { ...m }
              delete rest.coverAspect
              return id === 'default' ? rest : { ...rest, coverAspect: id }
            })
          }
        >
          {label}
        </button>
      ))}
      <button
        type="button"
        role="menuitem"
        data-danger=""
        onClick={() =>
          onChange((m) => {
            const rest = withoutCover(m)
            delete rest.coverAspect
            return rest
          })
        }
      >
        Remove cover
      </button>
    </>
  )
}

/**
 * A button whose choices open below it; a choice, a click elsewhere or Escape closes it.
 * It shows `trigger` alone, or `icon` with the label (the label alone on a phone's screen is
 * too much: there only the icon shows).
 */
function Menu({
  label,
  children,
  icon,
  trigger,
  className,
  iconTrigger,
}: {
  label: string
  children: React.ReactNode
  icon?: React.ReactNode
  trigger?: React.ReactNode
  className?: string
  /** Marks the button for the icon picker, which stays open when it is clicked. */
  iconTrigger?: boolean
}) {
  const [open, setOpen] = useState(false)
  const host = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    focusFirst(list.current)
    const close = (e: Event) => {
      if (
        e instanceof KeyboardEvent ? e.key === 'Escape' : !host.current?.contains(e.target as Node)
      )
        setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])
  return (
    <div ref={host} className={styles.menuHost}>
      <button
        type="button"
        className={className ?? `${controls.ghost} ${styles.lookButton}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-icon-trigger={iconTrigger ? '' : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {trigger ?? (
          <>
            {icon}
            <span className={styles.word}>{label}</span>
          </>
        )}
      </button>
      {open && (
        <div
          ref={list}
          className={`${controls.panel} ${styles.menu}`}
          role="menu"
          aria-label={label}
          onClick={() => setOpen(false)}
          onKeyDown={menuKeys}
        >
          {children}
        </div>
      )}
    </div>
  )
}
