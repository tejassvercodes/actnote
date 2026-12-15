import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource-variable/outfit'
import '@fontsource-variable/dm-sans'
import './index.css'
import './glass.css'
import { restoreStorage } from './lib/storage'

// Saved data is read from native storage before the app (and its store) loads,
// so the first frame already shows the user's own tasks.
restoreStorage()
  .catch(() => undefined)
  .then(() => import('./App'))
  .then(({ default: App }) => {
    ReactDOM.createRoot(document.getElementById('root')!).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    )
  })
