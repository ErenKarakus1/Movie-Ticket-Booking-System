import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import AdminApp from './AdminApp'
import './styles.css'
import './admin.css'
import './booking-reference.css'
import './payment.css'
import './seat-picker.css'

function Root() {
  return window.location.pathname.startsWith('/admin') ? <AdminApp /> : <App />
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
)
