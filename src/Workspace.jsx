import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { BaseUIProvider, Select } from '@acongm-peng/base-ui'
import '@acongm-peng/base-ui/style.css'
import {
  BookOpen,
  ChevronRight,
  Clock3,
  FilePlus2,
  FolderPlus,
  FolderOpen,
  FileText,
  Plus,
  Star,
  StarFilled,
  Archive,
  Trash2,
  Users,
  X,
  Search,
  PanelLeft,
} from '@acongm-peng/platform-header/icons'
import { notesClient } from './client'
import { pruneDrafts } from './autosave'
import { blank, writeInput, notePath, ordered, parsePath } from './notes'
import { Document } from './Document'
import './style.css'

const clearInaccessible = (home) => {
  try {
    pruneDrafts(window.sessionStorage, home)
  } catch {
    /* Private browsing can deny access to session storage entirely. */
  }
}
export const login = () =>
  'https://auth.acongm.com/login?return_to=' + encodeURIComponent(location.origin + location.pathname)

// 核验期间只渲染固定形状，不用旧账号的标题、条数或成员信息生成占位。
const OpeningSpace = () => (
  <div className="dh-work dh-opening">
    <div className="dh-sidebar" aria-hidden="true">
      <div className="dh-placeholder" />
      <div className="dh-placeholder" />
      <div className="dh-placeholder" />
    </div>
    <div className="dh-main">
      <div className="dh-document">
        <div role="status" className="dh-line">
          <BookOpen size={20} aria-hidden="true" />
          正在打开空间…
        </div>
        <div className="dh-placeholder" aria-hidden="true" />
        <div className="dh-placeholder" aria-hidden="true" />
      </div>
    </div>
  </div>
)

export const Workspace = ({ path, active, bridge, onAccount }) => {
  const [home, setHome] = useState()
  const [error, setError] = useState('')
  const [verified, setVerified] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [showMembers, members] = useState(false)
  const [drawer, openDrawer] = useState(false)
  const [portal, setPortal] = useState(null)
  const position = useRef()
  const search = useRef(null)
  const route = parsePath(path)
  const space =
    home?.spaces.find((s) => s.id === route.spaceId) ?? home?.spaces.find((s) => s.kind === 'personal')
  const invalidate = () => {
    setVerified(false)
    setRefresh((n) => n + 1)
  }
  const session = useMemo(
    () =>
      notesClient(
        bridge.apiBase,
        (status) => {
          if (status === 401) clearInaccessible(null)
          setHome(null)
          setVerified(false)
          setError(status === 403 ? '当前账号没有访问权限' : '')
        },
        invalidate,
      ),
    [bridge],
  )
  const client = useMemo(() => (home?.userId ? session.forUser(home.userId) : null), [session, home?.userId])
  useLayoutEffect(() => {
    if (!active) setVerified(false)
  }, [active])
  useEffect(() => {
    if (!active) return
    let task
    let checking = false
    const reload = (verify) => {
      task?.abort()
      task = new AbortController()
      checking = verify
      const { signal } = task
      session
        .home(signal)
        .then((data) => {
          if (signal.aborted) return
          clearInaccessible(data)
          setHome(data)
          setError('')
          setVerified(true)
        })
        .catch((e) => {
          if (signal.aborted) return
          if (e.status === 401 || e.status === 403) return
          // Keep an already opened, unsaved note mounted during a transient network failure.
          setError(e.message)
        })
        .finally(() => {
          if (!signal.aborted) checking = false
        })
    }
    reload(true)
    const leave = () => {
      checking = false
    }
    const resume = (event) => {
      if (event.type === 'pageshow' && !event.persisted) return
      if (document.visibilityState === 'hidden' || event.type === 'pagehide') {
        task?.abort()
        setVerified(false)
        leave()
        return
      }
      // 一次前台恢复的 visibilitychange、pageshow 和 focus 共用核验，离开前的请求不能复用。
      setVerified(false)
      setError('')
      if (checking && event.type !== 'online') return
      reload(true)
    }
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden' && !checking) reload(false)
    }, 60000)
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('blur', leave)
    window.addEventListener('pagehide', resume)
    window.addEventListener('focus', resume)
    window.addEventListener('online', resume)
    window.addEventListener('pageshow', resume)
    return () => {
      clearInterval(timer)
      task?.abort()
      window.removeEventListener('blur', leave)
      window.removeEventListener('pagehide', resume)
      window.removeEventListener('focus', resume)
      window.removeEventListener('online', resume)
      window.removeEventListener('pageshow', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [active, session, refresh])
  useLayoutEffect(() => {
    onAccount?.(verified ? home : null)
  }, [home, verified, onAccount])
  useLayoutEffect(() => {
    if (!active) return
    if (!home || !verified) return bridge.setHeader({ detail: '笔记' })
    const focus = () => {
      openDrawer(true)
      requestAnimationFrame(() => search.current?.focus())
    }
    const clear = bridge.setHeader(
      {
        detail: '笔记',
        search: true,
        selectors: [
          {
            label: '笔记空间',
            value: notePath(space.id),
            items: home.spaces.map((item) => ({ label: item.name, path: notePath(item.id) })),
          },
        ],
      },
      (action) => {
        if (action === 'search') focus()
      },
    )
    const key = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        focus()
      }
    }
    window.addEventListener('keydown', key)
    return () => {
      clear()
      window.removeEventListener('keydown', key)
    }
  }, [home, space, bridge, active, verified])
  useEffect(() => {
    openDrawer(false)
    members(false)
  }, [path, home?.userId])
  const reload = () => {
    setError('')
    if (home === null) setHome(undefined)
    setRefresh((n) => n + 1)
  }
  const visible = active && verified
  useLayoutEffect(() => {
    // 隐藏长笔记会把容器高度缩回一屏。只向同一账号的同一篇笔记恢复阅读位置。
    if (!visible || !portal) return
    const slot = portal.closest('.remote-slot')
    const viewport = slot ?? document.scrollingElement
    if (!viewport) return
    const target = slot ?? window
    if (position.current?.path === path && position.current?.userId === home.userId) {
      viewport.scrollTop = position.current.top
    } else position.current = undefined
    const remember = () => {
      if (!slot?.hidden) position.current = { path, userId: home.userId, top: viewport.scrollTop }
    }
    target.addEventListener('scroll', remember, { passive: true })
    return () => target.removeEventListener('scroll', remember)
  }, [visible, portal, home?.userId, path])
  const allowed = !route.spaceId || route.spaceId === space?.id
  return (
    <div className="dh" hidden={!active}>
      {!verified && !error && home !== null && <OpeningSpace />}
      {!verified && (error || home === null) && (
        <div className="dh-start">
          <BookOpen size={32} />
          <h1>在线笔记</h1>
          {error ? (
            <>
              <p role="alert">{error}</p>
              <button type="button" onClick={reload}>
                重试
              </button>
            </>
          ) : (
            <a className="dh-primary" href={login()}>
              登录后使用笔记
            </a>
          )}
        </div>
      )}
      {home && space && (
        <div key={home.userId} ref={setPortal} hidden={!visible}>
          {visible && error && (
            <div className="dh-error" role="alert">
              {error}
              <button onClick={reload}>重试</button>
            </div>
          )}
          {allowed ? (
            <BaseUIProvider portalContainer={portal}>
              <Library
                key={space.id}
                {...{ client, space, home, bridge, search, drawer, openDrawer }}
                active={visible}
                noteId={route.noteId}
                showMembers={() => members(true)}
              />
            </BaseUIProvider>
          ) : (
            <div className="dh-start">
              <span>无法访问该空间</span>
              <button onClick={() => bridge.open('/')}>返回个人空间</button>
            </div>
          )}
          {allowed && visible && showMembers && (
            <Members {...{ space, client, home, reload, bridge }} close={() => members(false)} />
          )}
        </div>
      )}
    </div>
  )
}

const tabs = [
  ['open', '全部笔记', BookOpen],
  ['recent', '最近访问', Clock3],
  ['star', '我的收藏', Star],
  ['archive', '归档', Archive],
  ['trash', '回收站', Trash2],
]
const Library = ({ client, space, home, noteId, bridge, showMembers, search, drawer, openDrawer, active }) => {
  const [rows, setRows] = useState([])
  const [query, setQuery] = useState('')
  const [tab, select] = useState('open')
  const [failed, setFailed] = useState('')
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [collapsed, collapse] = useState(new Set())
  const [creating, create] = useState(null)
  const role =
    space.owner_id === home.userId
      ? 'owner'
      : home.members.find((m) => m.user_id === home.userId && m.space_id === space.id)?.role
  const editable = role === 'owner' || role === 'editor'
  const reload = () => setRefresh((n) => n + 1)
  useEffect(() => {
    const task = new AbortController()
    client
      .list(space.id, '', task.signal)
      .then((items) => {
        if (!task.signal.aborted) {
          setRows(items)
          setReady(true)
          setFailed('')
        }
      })
      .catch((e) => {
        if (!task.signal.aborted) setFailed(e.message)
      })
    return () => task.abort()
  }, [client, space, refresh])
  const [hits, setHits] = useState([])
  useEffect(() => {
    if (!query.trim()) return
    const task = new AbortController()
    const timer = setTimeout(() => {
      client
        .list(space.id, query, task.signal)
        .then((items) => {
          if (!task.signal.aborted) setHits(items)
        })
        .catch((e) => {
          if (!task.signal.aborted) setFailed(e.message)
        })
    }, 220)
    return () => {
      clearTimeout(timer)
      task.abort()
    }
  }, [client, space, query, refresh])
  const run = async (action) => {
    setBusy(true)
    setFailed('')
    try {
      await action()
    } catch (e) {
      setFailed(e.message)
    } finally {
      setBusy(false)
    }
  }
  const open = (id) => bridge.open(notePath(space.id, id))
  const add = (kind, title, parent_id = null, body = blank()) =>
    run(async () => {
      const id = crypto.randomUUID()
      await client.save(space.id, id, writeInput({ title, parent_id, kind, body, state: 'open' }))
      setQuery('')
      select('open')
      create(null)
      reload()
      open(id)
    })
  const saveMeta = (updated) => {
    const patch = (items) => items.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
    setRows(patch)
    setHits(patch)
  }
  const favorite = (row) =>
    run(async () => {
      const result = await client.preference(row.id, !row.favorite)
      saveMeta({ ...result, id: row.id })
    })
  const display = query ? hits : rows
  const visible = display.filter((row) => {
    if (tab === 'star') return row.state === 'open' && row.favorite
    if (tab === 'recent') return row.state === 'open' && row.visited_at
    return row.state === tab
  })
  const tree = tab === 'open' && !query ? ordered(visible, collapsed) : visible
  if (tab === 'recent') tree.sort((left, right) => right.visited_at.localeCompare(left.visited_at))
  const invitations = home.members.filter(
    (m) => m.user_id === null && !home.spaces.some((s) => s.id === m.space_id),
  )
  const current = rows.find((r) => r.id === noteId)
  const newNote = () => add('note', '未命名笔记')
  const toggle = (id) =>
    collapse((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  return (
    <div className="dh-work" data-drawer={drawer}>
      <aside className="dh-sidebar">
        <div className="dh-line">
          <strong>{space.name}</strong>
          <button onClick={showMembers} aria-label="空间与成员" title="空间与成员">
            <Users />
            {invitations.length || null}
          </button>
          <button className="dh-mobile" onClick={() => openDrawer(false)} aria-label="关闭目录">
            <X />
          </button>
        </div>
        <label className="dh-search">
          <Search />
          <input
            placeholder="搜索标题或正文"
            maxLength={128}
            type="search"
            value={query}
            ref={search}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {tabs.map(([key, name, Icon]) => (
          <button className="dh-nav" key={key} aria-pressed={tab === key} onClick={() => select(key)}>
            <Icon />
            {name}
          </button>
        ))}
        <div className="dh-line dh-divider">
          <span>{query ? '搜索结果' : '目录'}</span>
          {editable && (
            <>
              <button title="新建文件夹" aria-label="新建文件夹" onClick={() => create('folder')}>
                <FolderPlus />
              </button>
              <button title="新建笔记" aria-label="新建笔记" onClick={newNote} disabled={busy}>
                <FilePlus2 />
              </button>
            </>
          )}
        </div>
        {creating && (
          <form
            className="dh-line"
            onSubmit={(e) => {
              e.preventDefault()
              add('folder', e.currentTarget.elements.folder.value)
            }}
          >
            <input name="folder" autoFocus placeholder="文件夹名称" required maxLength={180} />
            <button disabled={busy} aria-label="创建文件夹">
              <Plus />
            </button>
            <button type="button" aria-label="取消" onClick={() => create(null)}>
              <X />
            </button>
          </form>
        )}
        {failed && (
          <div role="alert" className="dh-error">
            {failed}
            <button onClick={reload}>重试</button>
          </div>
        )}
        {ready && !tree.length && <p className="dh-muted">{query ? '没有匹配的笔记' : '暂无内容'}</p>}
        {tree.map((row) => (
          <div
            key={row.id}
            style={{ paddingLeft: Math.min(80, (row.level || 0) * 14) }}
            className="dh-row"
            data-current={row.id === noteId}
          >
            {row.hasChildren && (
              <button
                aria-label="展开或折叠"
                aria-expanded={!collapsed.has(row.id)}
                onClick={() => toggle(row.id)}
              >
                <ChevronRight />
              </button>
            )}
            <button
              className="dh-tree-note"
              onClick={() => {
                openDrawer(false)
                open(row.id)
              }}
            >
              {row.kind === 'folder' ? <FolderOpen /> : <FileText />}
              <span>{row.title}</span>
            </button>
            <button
              title={row.favorite ? '取消收藏' : '收藏'}
              aria-pressed={!!row.favorite}
              aria-label={row.favorite ? '取消收藏' : '收藏'}
              onClick={() => favorite(row)}
            >
              {row.favorite ? <StarFilled /> : <Star />}
            </button>
          </div>
        ))}
      </aside>
      <section className="dh-main">
        <button className="dh-mobile" onClick={() => openDrawer(true)}>
          <PanelLeft />
          目录
        </button>
        {!!invitations.length && <button onClick={showMembers}>{invitations.length} 个待处理邀请</button>}
        {noteId ? (
          <Document
            key={noteId + ':' + role}
            {...{ noteId, current, space, client, rows, editable, add, saveMeta, open, home, ready, active }}
          />
        ) : (
          <div className="dh-start">
            <BookOpen size={34} />
            <h1>{space.name}</h1>
            {editable && (
              <button className="dh-primary" disabled={busy} onClick={newNote}>
                <Plus />
                新建笔记
              </button>
            )}
            <button onClick={showMembers}>
              <Users />
              空间与成员
            </button>
            {rows
              .filter((r) => r.kind === 'note' && r.state === 'open')
              .slice(0, 5)
              .map((row) => (
                <button className="dh-recent" key={row.id} onClick={() => open(row.id)}>
                  <FileText />
                  {row.title}
                  <small>{new Date(row.updated_at).toLocaleDateString()}</small>
                </button>
              ))}
          </div>
        )}
      </section>
    </div>
  )
}

const permissions = [
  { value: 'viewer', label: '阅读' },
  { value: 'editor', label: '编辑' },
]

const Members = ({ space, home, client, bridge, reload, close }) => {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dialog = useRef(null)
  useEffect(() => {
    const d = dialog.current
    d.showModal()
    return () => d.close()
  }, [])
  const run = async (action) => {
    setBusy(true)
    setError('')
    try {
      await action()
      reload()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  const team = space.kind === 'team' && space.owner_id === home.userId
  return (
    <dialog ref={dialog} className="dh-modal" onCancel={close} aria-label="空间与成员">
      <div className="dh-line">
        <h2>空间与成员</h2>
        <button onClick={close} aria-label="关闭">
          <X />
        </button>
      </div>
      {error && (
        <p role="alert" className="dh-error">
          {error}
        </p>
      )}
      <fieldset disabled={busy}>
        {home.members
          .filter((member) => !member.user_id && !home.spaces.some((s) => s.id === member.space_id))
          .map((m) => (
            <div key={m.id} className="dh-line">
              <span>团队邀请 · {m.role === 'editor' ? '编辑' : '阅读'}</span>
              <button
                onClick={() =>
                  run(async () => {
                    const result = await client.accept(m.id)
                    bridge.open(notePath(result.spaceId))
                    close()
                  })
                }
              >
                加入
              </button>
              <button onClick={() => run(() => client.remove(m.id))}>拒绝</button>
            </div>
          ))}
        <form
          className="dh-line"
          onSubmit={(e) => {
            e.preventDefault()
            const name = e.target.elements.team.value.trim()
            if (name)
              run(async () => {
                const added = await client.team(name)
                bridge.open(notePath(added.id))
                close()
              })
          }}
        >
          <input name="team" placeholder="新团队空间名称" maxLength={80} required />
          <button>创建空间</button>
        </form>
        {team && (
          <>
            <h3>{space.name}</h3>
            <form
              className="dh-line"
              onSubmit={(e) => {
                e.preventDefault()
                const form = e.target
                run(async () => {
                  await client.invite(space.id, form.elements.mail.value, form.elements.access.value)
                  form.reset()
                })
              }}
            >
              <input type="email" name="mail" placeholder="成员邮箱" required />
              <Select name="access" label="成员权限" items={permissions} defaultValue="viewer" disabled={busy} />
              <button>邀请</button>
            </form>
            {home.members
              .filter((m) => m.space_id === space.id)
              .map((m) => (
                <div className="dh-line" key={m.id}>
                  <span>
                    {m.email}
                    {!m.user_id ? ' · 待接受' : ''}
                  </span>
                  <Select
                    label="调整权限"
                    items={permissions}
                    value={m.role}
                    disabled={busy}
                    onValueChange={(role) => run(() => client.grant(m.id, role))}
                  />
                  <button onClick={() => run(() => client.remove(m.id))}>移除</button>
                </div>
              ))}
          </>
        )}
      </fieldset>
    </dialog>
  )
}
