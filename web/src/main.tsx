import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { listenForInstall } from './lib/install'
import { applyTheme } from './lib/theme'
import { listenForBack } from './lib/native'
import { watchForUpdate } from './lib/update'

listenForInstall()
applyTheme('auto') // until the saved choice is read
void listenForBack()
watchForUpdate()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
