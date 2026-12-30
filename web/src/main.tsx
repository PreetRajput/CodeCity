import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './style.css'
import './repository.css'
import './review/review.css'
import './assistant/assistant.css'
import './review/sharing.css'
import { App } from './App'

createRoot(document.getElementById('root')!).render(<App />)
