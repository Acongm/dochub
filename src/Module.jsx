import { useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { Workspace } from './Workspace'

const roots = new WeakMap()
const Notes = ({ bridge }) => {
  const snapshot = useSyncExternalStore(bridge.subscribe, bridge.getSnapshot)
  return <Workspace active={snapshot.active} path={snapshot.localPath} bridge={bridge} />
}

export const mount = (element, { bridge }) => {
  const root = createRoot(element)
  roots.set(element, root)
  root.render(<Notes bridge={bridge} />)
}
export const unmount = (element) => {
  roots.get(element)?.unmount()
  roots.delete(element)
}
