import React from 'react'
import UserPage from './pages/UserPage'
import AdminPage from './pages/AdminPage'

export default function App() {
  const isAdmin = window.location.pathname.startsWith('/admin')
  return isAdmin ? <AdminPage /> : <UserPage />
}
