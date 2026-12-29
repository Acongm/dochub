import { useEffect, useMemo, useRef, useState } from 'react'
import { Select } from '@acongm-peng/base-ui'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import {
  Archive,
  ArchiveRestore,
  Bold,
  BookOpen,
  Braces,
  Code2,
  Copy,
  Columns3,
  FileDown,
  FileUp,
  FolderOpen,
  Heading1,
  Heading2,
  History,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  Plus,
  Quote,
  Redo2,
  Rows3,
  Table2,
  Trash2,
  Undo2,
  X,
} from '@acongm-peng/platform-header/icons'
import { autosave, draftKey } from './autosave'
import { descendants } from './notes'
import { editorExtensions, download } from './editor'

export const Document = (props) => {
  const { client, noteId, space, saveMeta, ready, current } = props
  const [document, show] = useState(null)
  const [error, fail] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const task = new AbortController()
    fail('')
    client
      .open(noteId, task.signal)
      .then((note) => {
        if (task.signal.aborted) return
        if (note.space_id !== space.id) throw new Error('笔记与当前空间不匹配')
        show(note)
        client
          .preference(note.id)
          .then((result) => {
            if (!task.signal.aborted) saveMeta({ id: note.id, ...result })
          })
          .catch((e) => {
            if (!task.signal.aborted) fail(e.message)
          })
      })
      .catch((e) => {
        if (!task.signal.aborted) fail(e.message)
      })
    return () => task.abort()
  }, [noteId, client, space.id, attempt])
  if (!document)
    return (
      <p className="dh-start" role="status">
        {error || '正在打开笔记…'}
        {error && <button onClick={() => retry((n) => n + 1)}>重试</button>}
      </p>
    )
  return (
    <>
      {error && <div className="dh-error">{error}</div>}
      <Editor {...props} original={document} editable={props.editable && (!ready || !!current)} />
    </>
  )
}

const labels = {
  saved: '已保存',
  dirty: '待保存',
  saving: '保存中…',
  error: '保存失败',
  conflict: '版本冲突',
}
const Editor = ({ client, space, original, rows, editable, add, saveMeta, open, home, active }) => {
  const [note, setNote] = useState(original)
  const draft = useRef(original)
  const [sync, setSync] = useState({ status: 'saved' })
  const [error, fail] = useState('')
  const [history, showHistory] = useState(false)
  const [head, setHead] = useState(null)
  const [move, moving] = useState(false)
  const [toolsOpen, setToolsOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const save = useRef()
  const image = useRef()
  const imported = useRef()
  const isFolder = note.kind === 'folder'
  const canEdit = editable && note.state === 'open'
  const change = (patch) => {
    const next = { ...draft.current, ...patch }
    draft.current = next
    setNote(next)
    save.current?.stage(next)
  }
  const editor = useEditor({
    extensions: editorExtensions(client, space.id),
    content: original.body,
    editable: canEdit && !isFolder,
    enableContentCheck: true,
    onContentError: () => fail('笔记格式暂不支持'),
    onUpdate: ({ editor }) => {
      if (editor.isEditable) change({ body: editor.getJSON() })
    },
    editorProps: {
      attributes: { 'aria-label': '笔记正文', role: 'textbox', 'aria-multiline': 'true', spellcheck: 'true' },
    },
  })
  const tableActive = useEditorState({ editor, selector: ({ editor }) => !!editor?.isActive('table') })
  useEffect(() => {
    if (!editor) return
    editor.setEditable(canEdit && !isFolder, false)
    if (!editable) return
    const queue = autosave({
      client,
      document: original,
      key: draftKey(home.userId, space.id, original.id),
      storage: {
        getItem: (key) => sessionStorage.getItem(key),
        setItem: (key, value) => sessionStorage.setItem(key, value),
        removeItem: (key) => sessionStorage.removeItem(key),
      },
      update: setSync,
      committed: saveMeta,
    })
    save.current = queue
    const recovered = queue.recover()
    if (recovered) {
      const next = { ...original, ...recovered, parent_id: recovered.parent }
      editor.commands.setContent(next.body, { emitUpdate: false })
      draft.current = next
      setNote(next)
    }
    window.addEventListener('online', queue.flush)
    return () => {
      save.current = null
      queue.detach()
      window.removeEventListener('online', queue.flush)
    }
  }, [editor, editable, original, client, home.userId, space.id])
  useEffect(() => {
    editor?.setEditable(canEdit && !isFolder, false)
  }, [editor, canEdit, isFolder])
  useEffect(() => {
    if (!sync.pending) return
    const protect = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [sync.pending])
  useEffect(() => {
    if (sync.status !== 'conflict') {
      setHead(null)
      return
    }
    const task = new AbortController()
    client
      .open(original.id, task.signal)
      .then(setHead)
      .catch((e) => {
        if (!task.signal.aborted) fail(e.message)
      })
    return () => task.abort()
  }, [sync.status, client, original.id])
  const exclude = useMemo(() => descendants(rows, note.id), [rows, note.id])
  const children = rows.filter((row) => row.parent_id === note.id && row.state === 'open')
  const resolve = (keep) => {
    const next = keep ? draft.current : head
    save.current.resolve(head, keep ? next : null)
    setNote(next)
    draft.current = next
    editor.commands.setContent(next.body, { emitUpdate: false })
  }
  const restore = (version) => {
    editor.commands.setContent(version.body, { emitUpdate: false, errorOnInvalidContent: true })
    change({ title: version.title, body: version.body })
    showHistory(false)
  }
  const importFile = async (event, md) => {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    setLoading(true)
    fail('')
    try {
      if (md) {
        const value = editor.markdown.parse(await file.text())
        await add('note', file.name.replace(/\.md$/i, ''), note.parent_id, value)
      } else {
        const asset = await client.upload(space.id, file)
        if (!editor.isDestroyed)
          editor
            .chain()
            .focus()
            .setImage({ src: 'attachment:' + asset.id, alt: file.name })
            .run()
      }
    } catch (e) {
      fail(e.message)
    } finally {
      setLoading(false)
    }
  }
  const parent = rows.find((r) => r.id === note.parent_id)
  const state = (value) => {
    change({ state: value })
    save.current.flush()
  }
  const tools = [
    ['撤销', Undo2, 'undo'],
    ['重做', Redo2, 'redo'],
    ['一级标题', Heading1, 'toggleHeading', { level: 1 }],
    ['二级标题', Heading2, 'toggleHeading', { level: 2 }],
    ['加粗', Bold, 'toggleBold'],
    ['斜体', Italic, 'toggleItalic'],
    ['无序列表', List, 'toggleBulletList'],
    ['有序列表', ListOrdered, 'toggleOrderedList'],
    ['引用', Quote, 'toggleBlockquote'],
    ['行内代码', Code2, 'toggleCode'],
    ['代码块', Braces, 'toggleCodeBlock'],
    ['插入表格', Table2, 'insertTable', { rows: 3, cols: 3, withHeaderRow: true }],
  ]
  if (tableActive)
    tools.push(
      ['增加行', Rows3, 'addRowAfter'],
      ['增加列', Columns3, 'addColumnAfter'],
      ['删除表格', Trash2, 'deleteTable'],
    )
  if (!editor) return null
  return (
    <article className="dh-document">
      <div className="dh-actions">
        {parent && (
          <button onClick={() => open(parent.id)}>
            <FolderOpen />
            {parent.title}
          </button>
        )}
        <span role="status" className="dh-muted">
          {editable ? labels[sync.status] : '只读'}
        </span>
        {sync.status === 'error' && <button onClick={() => save.current?.flush()}>重试</button>}
        {!isFolder && (
          <button title="版本历史" onClick={() => showHistory(true)}>
            <History />
            历史
          </button>
        )}
        {canEdit && (
          <>
            <button title="添加子笔记" onClick={() => add('note', '未命名笔记', note.id)}>
              <Plus />
              子笔记
            </button>
            <button title="移动" aria-expanded={move} onClick={() => moving((n) => !n)}>
              <FolderOpen />
              移动
            </button>
            {!isFolder && (
              <button
                title="复制笔记"
                aria-label="复制笔记"
                onClick={() => add('note', note.title + ' 副本', note.parent_id, note.body)}
              >
                <Copy />
              </button>
            )}
            {!children.length && (
              <>
                <button
                  disabled={sync.pending}
                  title="归档"
                  aria-label="归档"
                  onClick={() => state('archive')}
                >
                  <Archive />
                </button>
                <button
                  disabled={sync.pending}
                  title="移至回收站"
                  aria-label="移至回收站"
                  onClick={() => state('trash')}
                >
                  <Trash2 />
                </button>
              </>
            )}
          </>
        )}
        {editable && note.state !== 'open' && (
          <button
            disabled={sync.pending}
            onClick={() => {
              change({ state: 'open', parent_id: parent?.state === 'open' ? parent.id : null })
              save.current.flush()
            }}
          >
            <ArchiveRestore />
            恢复
          </button>
        )}
      </div>
      {move && canEdit && (
        <Select
          label="目标目录"
          value={note.parent_id ?? ''}
          items={[
            { value: '', label: '根目录' },
            ...rows
              .filter((item) => item.state === 'open' && !exclude.has(item.id))
              .map((item) => ({ value: item.id, label: item.title })),
          ]}
          onValueChange={(parentId) => {
            change({ parent_id: parentId || null })
            moving(false)
          }}
        />
      )}
      {(error || sync.message) && (
        <div className="dh-error" role="alert">
          {error || sync.message}
          <button onClick={() => fail('')} aria-label="关闭错误">
            <X />
          </button>
        </div>
      )}
      {sync.pending && !sync.savedLocally && <p role="alert">无法暂存草稿，保存成功前请勿离开。</p>}
      {head && (
        <aside className="dh-compare">
          <strong>云端有另一版本，双方内容均已保留</strong>
          <p>对照云端内容编辑下方笔记，再保存合并结果。</p>
          <Preview note={head} />
          <button onClick={() => resolve(false)}>使用云端版本</button>
          <button className="dh-primary" onClick={() => resolve(true)}>
            保存当前内容为新版本
          </button>
        </aside>
      )}
      <input
        className="dh-title"
        value={note.title}
        maxLength={180}
        aria-label="笔记标题"
        readOnly={!canEdit}
        onChange={(e) => change({ title: e.target.value })}
        onBlur={() => {
          if (!note.title.trim()) change({ title: '未命名笔记' })
        }}
      />
      {!isFolder && canEdit && (
        <button
          className="ac-base-collapse-trigger dh-tools-toggle"
          aria-controls={'dh-tools-' + note.id}
          aria-expanded={toolsOpen}
          onClick={() => setToolsOpen((value) => !value)}
        >
          编辑工具
        </button>
      )}
      {!isFolder && (
        <div id={'dh-tools-' + note.id} className="dh-toolbar" role="toolbar" aria-label="编辑工具">
          {canEdit && (
            <>
              {tools.map(([title, Icon, command, options]) => (
                <button
                  title={title}
                  aria-label={title}
                  key={command + title}
                  onClick={() => editor.chain().focus()[command](options).run()}
                >
                  <Icon />
                </button>
              ))}
              <button
                title="插入图片"
                aria-label="插入图片"
                disabled={loading}
                onClick={() => image.current.click()}
              >
                <ImagePlus />
              </button>
              <input
                hidden
                ref={image}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => importFile(e, false)}
              />
              <button
                title="导入 Markdown 为新笔记"
                aria-label="导入 Markdown 为新笔记"
                disabled={loading}
                onClick={() => imported.current.click()}
              >
                <FileUp />
              </button>
              <input
                hidden
                ref={imported}
                type="file"
                accept=".md,.markdown,text/markdown"
                onChange={(e) => importFile(e, true)}
              />
            </>
          )}
          <button title="导出 Markdown" aria-label="导出 Markdown" onClick={() => download(editor)}>
            <FileDown />
          </button>
        </div>
      )}
      {isFolder ? (
        children.map((item) => (
          <button key={item.id} className="dh-nav" onClick={() => open(item.id)}>
            <BookOpen />
            {item.title}
          </button>
        ))
      ) : (
        <EditorContent editor={editor} />
      )}
      {active && history && (
        <Versions
          client={client}
          note={note}
          canEdit={canEdit && !sync.pending}
          restore={restore}
          close={() => showHistory(false)}
        />
      )}
    </article>
  )
}

const extract = (node) =>
  node.text || node.content?.map(extract).join(node.type === 'paragraph' ? '' : '\n') || node.attrs?.alt || ''
const Preview = ({ note }) => (
  <div>
    <h3>{note.title}</h3>
    <pre>{extract(note.body)}</pre>
  </div>
)
const Versions = ({ client, note, canEdit, restore, close }) => {
  const [entries, setEntries] = useState([])
  const [compare, setCompare] = useState()
  const [failed, setFailed] = useState('')
  const [hasMore, setMore] = useState(false)
  const [fetching, fetch] = useState(false)
  const dialog = useRef(null)
  const more = () => {
    fetch(true)
    client
      .history(note.id, entries.length)
      .then((page) => {
        setMore(page.length === 50)
        setEntries((previous) => [...previous, ...page])
      })
      .catch((e) => setFailed(e.message))
      .finally(() => fetch(false))
  }
  useEffect(() => {
    more()
    const el = dialog.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog ref={dialog} onCancel={close} className="dh-modal dh-history" aria-label="版本历史">
      <div className="dh-line">
        <h2>版本历史</h2>
        <button onClick={close} aria-label="关闭">
          <X />
        </button>
      </div>
      {failed && <div role="alert">{failed}</div>}
      {compare && (
        <>
          <section className="dh-columns">
            <div>
              选中版本
              <Preview note={compare} />
            </div>
            <div>
              当前版本
              <Preview note={note} />
            </div>
          </section>
          {canEdit && (
            <button className="dh-primary" onClick={() => restore(compare)}>
              恢复为新版本
            </button>
          )}
        </>
      )}
      {entries.map((item) => (
        <button
          key={item.id}
          className="dh-nav"
          onClick={() =>
            client
              .revision(note.id, item.id)
              .then(setCompare)
              .catch((e) => setFailed(e.message))
          }
        >
          <ClockLabel item={item} />
          {item.title}
          {item.conflict ? ' · 冲突版本' : ''}
        </button>
      ))}
      {hasMore && (
        <button disabled={fetching} onClick={more}>
          更早版本
        </button>
      )}
    </dialog>
  )
}
const ClockLabel = ({ item }) => (
  <small>
    {new Date(item.created_at).toLocaleString()} · {item.author_id?.slice(0, 8) || '已注销成员'}
  </small>
)
