import { useContext } from 'react'
import { AuthContext } from './AuthContext.jsx'

/**
 * In its own file, not alongside AuthProvider, because Vite's fast refresh
 * only works reliably when a module exports components OR plain functions -
 * not both. This is the fix for the "only-export-components" lint warning.
 */
export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>')
  return context
}
