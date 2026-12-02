import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
// Yazı tipleri.
import '@fontsource-variable/inter';
import '@fontsource-variable/space-grotesk';
import './index.css'
import App from './App.jsx'

// Her sayfanın kendi adresi olsun diye uygulama yönlendirici içinde başlar.
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
