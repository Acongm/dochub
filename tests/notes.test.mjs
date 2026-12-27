import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { autosave } from '../src/autosave.js'
import { ordered, descendants, parsePath, notePath, blank } from '../src/notes.js'

test('folders, hidden branches, deep links and cycle exclusions', () => {
  const nodes = [
    { id: 'a', parent_id: null },
    { id: 'b', parent_id: 'a' },
    { id: 'c', parent_id: 'b' },
    { id: 'd', parent_id: null },
  ]
  assert.deepEqual(
    ordered(nodes).map((n) => n.level),
    [0, 1, 2, 0],
  )
  assert.deepEqual(
    ordered(nodes, new Set(['a'])).map((n) => n.id),
    ['a', 'd'],
  )
  assert.deepEqual([...descendants(nodes, 'a')], ['a', 'b', 'c'])
  const spaceId = crypto.randomUUID(),
    noteId = crypto.randomUUID()
  assert.deepEqual(parsePath(notePath(spaceId, noteId)), { spaceId, noteId })
  assert.equal(parsePath('/s/private?token=secret').spaceId, undefined)
})

const document = {
  id: 'note',
  space_id: 'space',
  revision: 'r1',
  title: '原稿',
  kind: 'note',
  state: 'open',
  body: blank(),
}
const harness = (save, map = new Map()) => {
  const events = []
  const storage = {
    getItem: (key) => map.get(key),
    setItem: (key, value) => map.set(key, value),
    removeItem: (key) => map.delete(key),
  }
  const queue = autosave({
    document,
    storage,
    client: { save },
    key: 'draft',
    delay: 30000,
    update: (event) => events.push(event),
    committed: () => {},
  })
  return { queue, events, map }
}

test('an edit during save advances only from the acknowledged revision', async (t) => {
  const calls = []
  const pending = Promise.withResolvers()
  const { queue, map } = harness(async (space, id, input) => {
    calls.push(input)
    if (calls.length === 1) return pending.promise
    return { revision: 'r3', conflict: false }
  })
  t.after(() => queue.dispose())
  queue.stage(document)
  const first = queue.flush()
  queue.stage({ ...document, title: '后来输入' })
  await queue.flush()
  assert.equal(calls.length, 1)
  pending.resolve({ revision: 'r2', conflict: false })
  await first
  await queue.flush()
  assert.equal(calls[1].expected, 'r2')
  assert.equal(calls[1].title, '后来输入')
  assert.equal(map.size, 0)
})

test('offline retry preserves the same request ID after remount', async (t) => {
  const calls = []
  const save = async (space, id, input) => {
    calls.push(input)
    if (calls.length === 1) throw new Error('offline')
    return { revision: 'r2', conflict: false }
  }
  const first = harness(save)
  first.queue.stage(document)
  await first.queue.flush()
  assert.equal(first.events.at(-1).status, 'error')
  first.queue.dispose()
  const retry = harness(save, first.map)
  t.after(() => retry.queue.dispose())
  assert.equal(retry.queue.recover().title, document.title)
  await retry.queue.flush()
  assert.deepEqual(calls[0], calls[1])
  assert.equal(first.map.size, 0)
})

test('stale content requires a deliberate merge, never an automatic overwrite', async (t) => {
  const calls = []
  const { queue, events, map } = harness(async (space, id, input) => {
    calls.push(input)
    return { revision: 'r' + (calls.length + 1), conflict: calls.length === 1 }
  })
  t.after(() => queue.dispose())
  queue.stage(document)
  await queue.flush()
  assert.equal(events.at(-1).status, 'conflict')
  queue.stage({ ...document, title: '合并稿' })
  await queue.flush()
  assert.equal(calls.length, 1)
  queue.resolve({ ...document, revision: 'r2' }, { ...document, title: '合并稿' })
  await queue.flush()
  await tick()
  assert.equal(calls[1].expected, 'r2')
  assert.equal(calls[1].title, '合并稿')
  assert.equal(map.size, 0)
})

test('editing a recovered draft retains its original base even if the server advanced while offline', async (t) => {
  const first = harness(() => assert.fail('unexpected write'))
  first.queue.stage({ ...document, title: '离线修改' })
  first.queue.dispose()
  let expected
  const next = autosave({
    document: { ...document, revision: 'r2' },
    key: 'draft',
    delay: 30000,
    storage: {
      getItem: (k) => first.map.get(k),
      setItem: (k, v) => first.map.set(k, v),
      removeItem: (k) => first.map.delete(k),
    },
    client: {
      save: async (space, id, input) => {
        expected = input.expected
        return { revision: 'r2', conflict: true }
      },
    },
    update: () => {},
    committed: () => assert.fail('conflicting version must be preserved'),
  })
  t.after(() => next.dispose())
  assert.equal(next.recover().title, '离线修改')
  next.stage({ ...document, title: '恢复后继续编辑' })
  await next.flush()
  assert.equal(expected, 'r1')
})
