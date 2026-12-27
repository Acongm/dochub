import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@acongm-peng/ui-theme/tokens.css'
import { PlatformAccount, PlatformHeader, PlatformThemeSwitch } from '@acongm-peng/platform-header'
import { readTheme, setTheme, applyTheme } from '@acongm-peng/platform-header/theme'
import '@acongm-peng/platform-header/style.css'
import { Workspace, login } from './Workspace'
import './standalone.css'

const urls = {
  home: 'https://acongm.com/',
  docs: 'https://acongm.com/doc/core',
  chat: 'https://acongm.com/chat',
  edu: 'https://edu.acongm.com/',
  life: 'https://acongm.com/life',
  notes: 'https://acongm.com/notes',
}
const Standalone = () => {
  const [path, setPath] = useState(location.pathname)
  const [navigation, setNavigation] = useState()
  const [account, setAccount] = useState(null)
  const [mode, setMode] = useState(readTheme)
  const bridge = useMemo(() => {
    const open = (url, replace = false) => {
      history[replace ? 'replaceState' : 'pushState'](null, '', url)
      setPath(location.pathname)
    }
    return {
      apiBase: '/api/notes',
      open,
      setHeader(header, action) {
        setNavigation({ header, action, href: (path) => path, navigate: open })
        document.title = (header.detail || '笔记') + ' · Acongm'
        return () => setNavigation(undefined)
      },
    }
  }, [])
  useEffect(() => {
    const pop = () => setPath(location.pathname)
    const sync = () => {
      const value = readTheme()
      applyTheme(value)
      setMode(value)
    }
    const system = window.matchMedia('(prefers-color-scheme: dark)')
    sync()
    window.addEventListener('popstate', pop)
    window.addEventListener('storage', sync)
    system.addEventListener('change', sync)
    return () => {
      window.removeEventListener('popstate', pop)
      window.removeEventListener('storage', sync)
      system.removeEventListener('change', sync)
    }
  }, [])
  return (
    <>
      <PlatformHeader
        current="notes"
        urls={urls}
        logo="/brand.jpg"
        detail={navigation?.header.detail}
        navigation={navigation}
        actions={
          <>
            {account ? (
              <PlatformAccount
                label={account.name || '账号'}
                href="https://auth.acongm.com/account"
                logoutHref="https://auth.acongm.com/logout?return_to=https%3A%2F%2Fdochub.acongm.com%2F"
              />
            ) : (
              <PlatformAccount label="登录" href={login()} />
            )}
            <PlatformThemeSwitch
              value={mode}
              onValueChange={(value) => {
                setTheme(value)
                setMode(value)
              }}
            />
          </>
        }
      />
      <Workspace path={path} active bridge={bridge} onAccount={setAccount} />
    </>
  )
}
createRoot(document.getElementById('root')).render(<Standalone />)
