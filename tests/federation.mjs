import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { JSDOM, ResourceLoader, VirtualConsole } from 'jsdom'

const origin = 'https://dochub.acongm.com'
class Assets extends ResourceLoader {
  fetch(url) {
    const resource = new URL(url)
    assert.equal(resource.origin, origin)
    return readFile('dist' + resource.pathname)
  }
}
const until = async (condition) => {
  const deadline = Date.now() + 4500
  while (Date.now() < deadline) {
    if (condition()) return
    await new Promise((resolve) => setImmediate(resolve))
  }
  assert.fail('Timed out waiting for mounted application')
}

test('real notes container uses host history and clears the previous account on reactivation', async (t) => {
  const issues = []
  const virtualConsole = new VirtualConsole()
  virtualConsole.on('jsdomError', (e) => issues.push(e))
  virtualConsole.on('error', (e) => issues.push(e))
  const dom = new JSDOM('<header></header><div id="app"></div>', {
    url: 'https://acongm.com/notes',
    runScripts: 'dangerously',
    resources: new Assets(),
    virtualConsole,
  })
  t.after(() => dom.window.close())
  const { window } = dom
  const { document } = window
  Object.assign(window, { Response, Request, Headers, TextEncoder, TextDecoder, structuredClone })
  const space = crypto.randomUUID(),
    note = crypto.randomUUID(),
    rev = crypto.randomUUID()
  let identity = '帐号甲'
  let role = 'editor'
  let connected = true
  const writes = []
  const personal = crypto.randomUUID()
  const row = {
    id: note,
    space_id: space,
    title: '机器学习读书笔记',
    state: 'open',
    revision: rev,
    parent_id: null,
    kind: 'note',
  }
  window.fetch = async (url, init) => {
    assert.equal(init.cache, 'no-store')
    assert.ok(url.startsWith('/api/notes/'))
    if (!connected) throw new TypeError('offline')
    if (!identity) return Response.json({}, { status: 401 })
    if (url.endsWith('/home'))
      return Response.json({
        userId: identity,
        spaces: [
          ...(role ? [{ id: space, owner_id: 'owner', name: '我的笔记', kind: 'team' }] : []),
          { id: personal, owner_id: identity, name: '个人', kind: 'personal' },
        ],
        members: role ? [{ space_id: space, user_id: identity, role }] : [],
      })
    if (url.endsWith('/preference')) return Response.json({ note_id: note })
    if (init.method === 'PUT' && url.endsWith('/' + note)) {
      writes.push([identity, JSON.parse(init.body).title])
      return Response.json({ revision: crypto.randomUUID(), conflict: false })
    }
    if (url.endsWith('/' + note))
      return Response.json({
        ...row,
        body: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: '私有内容' }] }],
        },
      })
    return Response.json({ rows: [row], preferences: [] })
  }
  const script = document.createElement('script')
  script.src = origin + '/mf/remote.js'
  await new Promise((resolve, reject) => {
    script.onload = resolve
    script.onerror = reject
    document.head.append(script)
  })
  await window.notes.init({})
  const remote = (await window.notes.get('./Module'))()
  const mount = document.getElementById('app')
  let snapshot = { active: true, localPath: '/s/' + space, project: 'notes', theme: 'system' }
  let header
  const listeners = new Set()
  const change = (patch) => {
    snapshot = { ...snapshot, ...patch }
    for (const listener of listeners) listener()
  }
  const bridge = {
    apiBase: '/api/notes',
    getSnapshot: () => snapshot,
    subscribe: (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    open: (localPath) => change({ localPath }),
    setHeader: (value) => {
      header = value
      return () => {
        header = undefined
      }
    },
  }
  try {
    remote.mount(mount, { bridge })
    await until(() => mount.querySelector('.dh-tree-note'))
    assert.equal(header.selectors[0].items[0].label, '我的笔记')
    mount.querySelector('.dh-tree-note').click()
    await until(() => mount.textContent.includes('私有内容'))
    assert.equal(snapshot.localPath, '/s/' + space + '/n/' + note)
    const editor = mount.querySelector('.tiptap')
    assert.ok(editor)
    const tools = mount.querySelector('.dh-tools-toggle')
    assert.equal(tools.getAttribute('aria-controls'), mount.querySelector('[role=toolbar]').id)
    assert.equal(tools.getAttribute('aria-expanded'), 'false')
    tools.click()
    await until(() => tools.getAttribute('aria-expanded') === 'true')
    const move = mount.querySelector('button[title="移动"]')
    move.click()
    const target = () => mount.querySelector('[role=combobox][aria-label="目标目录"]')
    await until(target)
    assert.equal(target().textContent, '根目录')
    move.click()
    await until(() => !target())
    change({ active: false })
    await until(() => !header)
    change({ active: true })
    await until(() => header?.search)
    assert.equal(mount.querySelector('.tiptap'), editor)
    assert.equal(tools.getAttribute('aria-expanded'), 'true')
    change({ active: false })
    await until(() => !header)
    change({ active: true })
    await until(() => header?.search)
    const title = () => mount.querySelector('.dh-title')
    const editTitle = (value) => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(title(), value)
      title().dispatchEvent(new window.Event('input', { bubbles: true }))
    }
    // A same-tab refresh while offline cannot expose any content until the next verified session.
    const key = 'notes:draft:' + identity + ':' + space + ':' + note
    connected = false
    editTitle('断网编辑')
    await until(() => window.sessionStorage.getItem(key))
    remote.unmount(mount)
    remote.mount(mount, { bridge })
    await until(() => mount.querySelector('[role=alert]'))
    assert.ok(!title())
    assert.ok(window.sessionStorage.getItem(key))
    connected = true
    window.dispatchEvent(new window.Event('online'))
    await until(() => title()?.value === '断网编辑')
    await until(() => !window.sessionStorage.getItem(key))
    assert.deepEqual(writes, [['帐号甲', '断网编辑']])
    // The shared login changes before the queued write. The second editor must never send it.
    editTitle('仅甲的未同步草稿')
    await until(() => window.sessionStorage.getItem(key))
    identity = '帐号乙'
    window.dispatchEvent(new window.Event('online'))
    await until(() => title()?.value === row.title && !window.sessionStorage.getItem(key))
    assert.equal(writes.length, 1)
    // Verify loss of edit access clears local text, history and the queued write.
    const editorKey = 'notes:draft:' + identity + ':' + space + ':' + note
    editTitle('仅乙可见的修改')
    await until(() => window.sessionStorage.getItem(editorKey))
    role = 'viewer'
    window.dispatchEvent(new window.Event('focus'))
    await until(() => title()?.readOnly && title()?.value === row.title)
    assert.equal(mount.querySelector('button[title="移动"]'), null)
    assert.equal(mount.querySelector('.dh-tools-toggle'), null)
    assert.equal(window.sessionStorage.getItem(editorKey), null)
    assert.equal(writes.length, 1)
    role = null
    window.dispatchEvent(new window.Event('focus'))
    await until(() => mount.textContent.includes('无法访问该空间'))
    assert.ok(!mount.textContent.includes('私有内容'))
    change({ active: false })
    await until(() => !header)
    identity = null
    change({ active: true })
    await until(() => mount.querySelector('a[href*="auth.acongm.com"]'))
    assert.ok(!mount.textContent.includes('私有内容'))
  } finally {
    remote.unmount(mount)
    assert.deepEqual(issues, [])
  }
  assert.equal(listeners.size, 0)
  assert.equal(mount.childNodes.length, 0)
})
