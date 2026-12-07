import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

// Service worker: rende il sito installabile (e servirà per le notifiche). Non dentro l'APK.
const native = !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
if ('serviceWorker' in navigator && !native && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => { /* pazienza */ })
}
