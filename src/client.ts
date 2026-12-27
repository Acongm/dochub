import { createApiClient, type ApiInput } from '@acongm-peng/agent-session-sdk/generated/client'

export const notesClient = (baseUrl: string, denied: (status: number) => void, changed: () => void) => {
  const { json } = createApiClient({
    pathPrefix: '/api/notes',
    baseUrl,
    credentials: 'same-origin',
    fetch: async (url, init) => {
      const response = await fetch(url, { ...init, cache: 'no-store' })
      if (response.ok) return response
      if (response.status === 401 || response.status === 403) denied(response.status)
      const payload: unknown = await response.json().catch(() => null)
      const message = payload && typeof payload === 'object' && 'message' in payload ? payload.message : null
      throw Object.assign(new Error(typeof message === 'string' ? message : '请求失败'), {
        status: response.status,
      })
    },
  })

  // A second tab can change the shared SSO cookie while this editor is offline. Bind each
  // private write to the principal that created its editor, even on retry and unmount.
  const checkEditor = async (account: string, spaceId: string, signal?: AbortSignal) => {
    const live = await json('NotesController_home', { signal })
    const sameUser = !!account && account === live.userId
    const owns = live.spaces.some((space) => space.id === spaceId && space.owner_id === account)
    const edits = live.members.some(
      (member) => member.space_id === spaceId && member.user_id === account && member.role === 'editor',
    )
    if (!sameUser || !(owns || edits)) {
      changed()
      throw new Error('笔记空间权限已变化')
    }
  }
  const list = (spaceId: string, search: string, offset: number, signal: AbortSignal) =>
    json('NotesController_list', { path: { spaceId }, query: { search, offset: String(offset) }, signal })
  type Page = Awaited<ReturnType<typeof list>>
  type Role = ApiInput<'NotesController_changeRole'>['body']['role']
  return {
    home: async (signal: AbortSignal) => {
      const data = await json('NotesController_home', { signal })
      if (!data.spaces.some((space) => space.kind === 'personal')) {
        const personal = await json('NotesController_createSpace', {
          body: { kind: 'personal', name: '个人空间' },
          signal,
        })
        data.spaces.unshift(personal)
      }
      return data
    },
    forUser: (account: string) => ({
      team: (name: string) => json('NotesController_createSpace', { body: { kind: 'team', name } }),
      invite: (spaceId: string, email: string, role: Role) =>
        json('NotesController_invite', { path: { spaceId }, body: { email, role } }),
      accept: (id: string) => json('NotesController_accept', { path: { id } }),
      remove: (id: string) => json('NotesController_remove', { path: { id } }),
      grant: (id: string, role: Role) => json('NotesController_changeRole', { path: { id }, body: { role } }),
      list: async (space: string, search: string, signal: AbortSignal) => {
        const notes: (Page['rows'][number] & Partial<Page['preferences'][number]>)[] = []
        do {
          const { rows, preferences } = await list(space, search, notes.length, signal)
          const byId = new Map(preferences.map((p) => [p.note_id, p]))
          notes.push(...rows.map((note) => ({ ...note, ...byId.get(note.id) })))
          if (rows.length < 100) return notes
        } while (!signal.aborted)
        throw signal.reason
      },
      preference: (id: string, favorite?: boolean) =>
        json('NotesController_updatePreference', { path: { id }, body: { favorite } }),
      open: (id: string, signal?: AbortSignal) => json('NotesController_open', { path: { id }, signal }),
      save: async (
        spaceId: string,
        id: string,
        body: ApiInput<'NotesController_save'>['body'],
        signal?: AbortSignal,
      ) => {
        await checkEditor(account, spaceId, signal)
        return json('NotesController_save', { path: { spaceId, id }, body, signal })
      },
      history: (id: string, offset: number) =>
        json('NotesController_history', { path: { id }, query: { offset: String(offset) } }),
      revision: (id: string, revisionId: string) =>
        json('NotesController_readVersion', { path: { id, revisionId } }),
      upload: async (spaceId: string, file: File) => {
        await checkEditor(account, spaceId)
        const body = new FormData()
        body.set('file', file)
        return json('NotesController_image', { path: { spaceId }, body })
      },
      image: (spaceId: string, id: string, signal: AbortSignal) =>
        json('NotesController_readImage', { path: { spaceId, id }, signal }),
    }),
  }
}
