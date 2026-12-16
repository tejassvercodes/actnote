import { env } from './config/env'
import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource-variable/outfit'
import '@fontsource-variable/dm-sans'
import './index.css'
import './glass.css'
import { flushStorage, restoreStorage } from './lib/storage'

class Recovery extends React.Component<React.PropsWithChildren, {failed:boolean}> {
  state = {failed:false}
  static getDerivedStateFromError() { return {failed:true} }
  render() {
    if (!this.state.failed) return this.props.children
    return <main className="p-6">ActNote could not display this screen. <button onClick={()=>location.reload()}>Restart ActNote</button></main>
  }
}

// Saved data is read from native storage before the app (and its store) loads,
// so the first frame already shows the user's own tasks.
document.addEventListener('visibilitychange', () => { void flushStorage() })
window.addEventListener('pagehide', () => { void flushStorage() })
Promise.race([restoreStorage(), new Promise<never>((_, reject) =>
  setTimeout(() => reject(new Error('Storage timeout')),env.startupTimeoutMs)
)])
  .then(() => import('./App'))
  .then(({ default: App }) => {
    ReactDOM.createRoot(document.getElementById('root')!).render(
      <React.StrictMode>
        <Recovery><App /></Recovery>
      </React.StrictMode>,
    )
  })
  .catch(() => {
    const root = document.getElementById('root')!
    root.textContent = 'ActNote could not open your data. Check storage and try again. '
    const retry = document.createElement('button')
    retry.textContent = 'Retry'
    retry.onclick = () => location.reload()
    root.append(retry)
  })
