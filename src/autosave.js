import { writeInput } from './notes.js'

export const draftKey = (userId, spaceId, noteId) => ['notes', 'draft', userId, spaceId, noteId].join(':')
// A failed network check is not a revocation. Only prune after a definitive sign-out,
// change of principal, or successful membership check that revoked edit access.
export const pruneDrafts = (storage, home) => {
  if (!storage) return
  const allowed = new Set(
    home?.spaces.filter((space) => space.owner_id === home.userId).map((space) => space.id),
  )
  for (const member of home?.members || []) {
    if (member.user_id === home.userId && member.role === 'editor') allowed.add(member.space_id)
  }
  for (let i = storage.length - 1; i >= 0; i--) {
    const key = storage.key(i)
    if (!key?.startsWith('notes:draft:')) continue
    const [, , userId, spaceId] = key.split(':')
    if (!home || home.userId !== userId || !allowed.has(spaceId)) storage.removeItem(key)
  }
}

// A retry reuses its request ID. A newer local edit can only advance from the acknowledged head.
export const autosave = ({ document, client, storage, key, update, committed, delay = 700 }) => {
  let waiting
  let sending
  let revision = document.revision
  let conflict = false
  let timer
  let running = false
  let alive = true
  let generation = 0
  let savedLocally = true
  const publish = (status, message) => {
    if (alive) update({ status, message, savedLocally, pending: !!(waiting || sending) })
  }
  const remember = () => {
    try {
      if (waiting || sending) storage.setItem(key, JSON.stringify({ waiting, sending }))
      else storage.removeItem(key)
      savedLocally = true
    } catch {
      savedLocally = false
    }
  }
  const flush = async () => {
    clearTimeout(timer)
    if (running || conflict || !alive || !(sending || waiting)) return
    if (!sending) {
      sending = waiting
      waiting = undefined
    }
    running = true
    publish('saving')
    const captured = sending
    const attempt = generation
    remember()
    try {
      const response = await client.save(document.space_id, document.id, captured)
      if (!alive || generation !== attempt) return
      if (response.conflict) {
        conflict = true
        revision = response.revision
        publish('conflict')
        return
      }
      revision = response.revision
      sending = undefined
      if (waiting) waiting.expected = revision
      remember()
      committed({
        ...document,
        revision,
        title: captured.title,
        parent_id: captured.parent,
        state: captured.state,
        updated_at: new Date().toISOString(),
      })
      publish(waiting ? 'dirty' : 'saved')
      if (waiting) timer = setTimeout(flush, 0)
    } catch (e) {
      if (alive && generation === attempt) publish('error', e.message)
    } finally {
      running = false
    }
  }
  const stage = (input) => {
    clearTimeout(timer)
    waiting = { ...writeInput(input), expected: revision }
    remember()
    if (conflict) return
    publish('dirty')
    timer = setTimeout(flush, delay)
  }
  const recover = () => {
    try {
      const cached = JSON.parse(storage.getItem(key))
      if (!cached) return
      const latest = cached.waiting || cached.sending
      if (!latest?.requestId || !latest.body) return
      revision = latest.expected ?? revision
      sending = cached.sending
      waiting = cached.waiting
      publish('dirty')
      timer = setTimeout(flush, delay)
      return latest
    } catch {
      savedLocally = false
    }
  }
  return {
    stage,
    recover,
    flush,
    resolve(head, merged) {
      generation++
      revision = head.revision
      conflict = false
      waiting = undefined
      sending = undefined
      remember()
      if (merged) stage(merged)
      else {
        committed(head)
        publish('saved')
      }
    },
    // Commence a queued write before leaving the route. Keep its recovery record until
    // a remount acknowledges the request, without committing into a different editor.
    detach() {
      try {
        // If the session changed, the enclosing workspace already invalidated this draft.
        if (waiting && !sending && !running && !conflict && storage.getItem(key)) void flush()
      } catch {
        savedLocally = false
      }
      alive = false
      clearTimeout(timer)
    },
    dispose() {
      alive = false
      clearTimeout(timer)
    },
  }
}
