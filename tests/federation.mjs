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
    if (!identity) return Response.json({}, { status: 401 })
    if (url.endsWith('/home'))
      return Response.json({
        userId: identity,
        spaces: [{ id: space, owner_id: identity, name: '我的笔记', kind: 'personal' }],
        members: [],
      })
    if (url.endsWith('/preference')) return Response.json({ note_id: note })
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
  let snapshot = { active: true, localPath: '/', project: 'notes', theme: 'system' }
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
    change({ active: false })
    await until(() => !header)
    change({ active: true })
    await until(() => header?.search)
    assert.equal(mount.querySelector('.tiptap'), editor)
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
