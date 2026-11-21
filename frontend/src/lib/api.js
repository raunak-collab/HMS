/**
 * The single way this app talks to the API.
 *
 * Nothing else in the codebase calls axios or fetch directly. That means the
 * token, the base path and error handling are configured once, here - and when
 * any of them changes, there is exactly one file to edit.
 */
import axios from 'axios'

const TOKEN_KEY = 'hms_token'

/**
 * WHERE THE TOKEN LIVES - and the honest trade-off.
 *
 * localStorage is readable by any JavaScript running on this page, so one XSS
 * bug leaks every logged-in session. The safer option is an httpOnly cookie:
 * the browser sends it automatically and JS cannot read it at all. That needs
 * backend changes (cookie parsing, CSRF protection) so we are not doing it
 * yet - but it is the upgrade path, and the 8-hour token expiry limits the
 * damage in the meantime.
 */
export const tokenStore = {
  get: () => sessionStorage.getItem(TOKEN_KEY),
  set: (token) => sessionStorage.setItem(TOKEN_KEY, token),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
}

export const api = axios.create({
  // Relative, never absolute. In dev Vite proxies this to :5000; in production
  // the API is served from the same origin. The app never knows the difference.
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
})

/**
 * REQUEST interceptor: attach the token to every outgoing call.
 * Without this, every single component would have to remember the header -
 * and the one that forgot would fail with a confusing 401.
 */
api.interceptors.request.use((config) => {
  const token = tokenStore.get()
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

/**
 * RESPONSE interceptor: one place to react to failures.
 *
 * A 401 means the token is gone or expired, so the session is over - clear it
 * and send the user to the login screen. A hard redirect (rather than React
 * Router) is deliberate: it throws away all in-memory state, so nothing from
 * the previous user can linger on screen.
 *
 * A 403 is NOT handled here. The user is validly logged in and simply not
 * allowed to do that - the page should say so, not log them out.
 */
let redirecting = false

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status

    /**
     * A failed LOGIN is a 401 too - and it must not be treated as an expired
     * session. Without this check, typing the wrong password redirects you to
     * the login page you are already on, wiping the form and the error message
     * before you can read it. (Found by actually clicking it.)
     *
     * The rule: 401 means "your session ended" only for a request that was
     * sent WITH a token.
     */
    const isLoginAttempt = error.config?.url?.includes('/auth/login')

    if (status === 401 && !isLoginAttempt && !redirecting) {
      redirecting = true
      tokenStore.clear()
      // Remember where they were, so login can send them back.
      const from = window.location.pathname + window.location.search
      window.location.replace(
        `/login?expired=1&from=${encodeURIComponent(from)}`
      )
    }

    return Promise.reject(error)
  }
)

/**
 * Turn any axios failure into a plain sentence a person can read.
 *
 * The API always answers errors as { error, message } - see the error
 * middleware on the server - so this mostly just digs that out. The fallbacks
 * cover the cases where there IS no response: the API is down, or the network
 * dropped, and error.response is undefined.
 */
export function errorMessage(error, fallback = 'Something went wrong.') {
  if (error.response?.data?.message) return error.response.data.message
  if (error.code === 'ERR_NETWORK') {
    return 'Cannot reach the server. Is the API running on port 5000?'
  }
  return error.message || fallback
}
