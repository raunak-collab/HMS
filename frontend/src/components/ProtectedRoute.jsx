import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/useAuth.js'
import Spinner from './Spinner.jsx'

/**
 * Wraps any route that needs a logged-in user.
 *
 * Three states, and all three need handling:
 *   loading  - we do not KNOW yet. Showing the login screen here would make
 *              every refresh flash, and might bounce a valid user out.
 *   no user  - send them to login, remembering where they were going.
 *   roles    - logged in, but not allowed here.
 */
export default function ProtectedRoute({ children, roles }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) return <Spinner label="Checking your session..." />

  if (!user) {
    // `state` carries the intended destination so login can return them to it
    // instead of dumping everyone on the dashboard.
    return <Navigate to="/login" replace state={{ from: location }} />
  }

  if (roles && !roles.includes(user.role)) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-10 text-center">
        <h2 className="text-xl font-semibold text-slate-800">Not allowed</h2>
        <p className="max-w-md text-sm text-slate-600">
          Your role ({user.role}) does not have access to this page. If you
          think that is wrong, ask an administrator.
        </p>
      </div>
    )
  }

  return children
}
