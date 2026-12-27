export const notePath = (spaceId, noteId) => '/s/' + spaceId + (noteId ? '/n/' + noteId : '')
export const parsePath = (path) => {
  const result = /^\/s\/([\da-f-]{36})(?:\/n\/([\da-f-]{36}))?\/?$/i.exec(path)
  return { spaceId: result?.[1], noteId: result?.[2] }
}
export const blank = () => ({ type: 'doc', content: [{ type: 'paragraph' }] })
export const writeInput = (note) => ({
  requestId: crypto.randomUUID(),
  expected: note.revision ?? null,
  parent: note.parent_id ?? null,
  title: note.title.trim() || '未命名笔记',
  state: note.state,
  kind: note.kind,
  body: note.body,
})

// Opening a folder or subpage should never move it underneath itself.
export const descendants = (nodes, id) => {
  const result = new Set([id])
  const queue = [id]
  while (queue.length) {
    const parent = queue.pop()
    for (const item of nodes) {
      if (item.parent_id !== parent || result.has(item.id)) continue
      result.add(item.id)
      queue.push(item.id)
    }
  }
  return result
}

export const ordered = (nodes, collapsed = new Set()) => {
  const byParent = new Map()
  const ids = new Set(nodes.map((node) => node.id))
  for (const row of nodes) {
    const parent = ids.has(row.parent_id) ? row.parent_id : null
    if (!byParent.has(parent)) byParent.set(parent, [])
    byParent.get(parent).push(row)
  }
  const queue = (byParent.get(null) || []).map((row) => ({ row, level: 0 })).reverse()
  const result = []
  while (queue.length) {
    const { row, level } = queue.pop()
    const children = byParent.get(row.id) || []
    result.push({ ...row, level, hasChildren: !!children.length })
    if (!collapsed.has(row.id))
      for (const child of [...children].reverse()) queue.push({ row: child, level: level + 1 })
  }
  return result
}
