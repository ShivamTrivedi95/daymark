import '@fontsource-variable/inter/index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'daymark-week/style.css'
import './docs.css'
import { Guide } from './Guide'

createRoot(document.getElementById('root')!).render(<StrictMode><Guide /></StrictMode>)
