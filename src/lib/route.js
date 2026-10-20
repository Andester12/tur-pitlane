import { useEffect, useState } from 'react'

// Tiny hash router: #/tasks, #/attendance … so the back button and links work.
export function useRoute() {
  const read = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || 'dashboard')
  const [route, setRoute] = useState(read)
  useEffect(() => {
    const onChange = () => { setRoute(read()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}

export function go(route) {
  location.hash = `/${route}`
}
