import { useEffect, useState } from 'react'
import { isIOS, isStandalone } from '../lib/notifications'

// Shows "install this app" help when running in a normal browser tab.
export default function InstallHint() {
  const [prompt, setPrompt] = useState(null)

  useEffect(() => {
    const onPrompt = (e) => { e.preventDefault(); setPrompt(e) }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  if (isStandalone()) return null

  if (prompt) {
    return (
      <div className="install-hint">
        <button className="btn" onClick={async () => { prompt.prompt(); await prompt.userChoice; setPrompt(null) }}>
          📲 Install TUR Pitlane
        </button>
      </div>
    )
  }

  if (isIOS()) {
    return (
      <div className="install-hint">
        <b>Install on iPhone:</b> open this page in <b>Safari</b>, tap <b>Share</b>, then <b>Add to Home Screen</b>.
        Notifications only work from the installed app.
      </div>
    )
  }

  return (
    <div className="install-hint">
      <b>Install on Android:</b> tap the browser menu <b>⋮</b>, then <b>Install app</b> or <b>Add to Home screen</b>.
    </div>
  )
}
