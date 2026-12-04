import { useCallback, useState } from 'react'

export type Theme = 'light' | 'dark'

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  )
  const toggle = useCallback(() => {
    setTheme(prev => {
      const next = prev === 'dark' ? 'light' : 'dark'
      document.documentElement.classList.toggle('dark', next === 'dark')
      // Mobile browsers tint their address bar with this colour.
      document.querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', next === 'dark' ? '#171717' : '#faf9f7')
      localStorage.setItem('scout-theme', next)
      return next
    })
  }, [])
  return [theme, toggle]
}
