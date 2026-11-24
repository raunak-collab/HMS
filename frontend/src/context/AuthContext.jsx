/**
 * Who is logged in, available to the whole app.
 *
 * Without this, every component that needs the current user would have to
 * fetch it, or it would have to be passed down through every layer as props.
 * Context is the tool for a value that is genuinely global: the user, the
 * theme, the language.
 */
import { createContext, useCallback, useEffect, useMemo, useState } from 'react'
import { api, tokenStore, errorMessage } from '../lib/api.js'

// eslint-disable-next-line react-refresh/only-export-components
export const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)

  /**
   * `loading` means "we do not know yet whether this person is logged in".
   *
   * On a page refresh the token is in localStorage but we cannot know if it is
   * still valid - that takes a round trip to /auth/me. Without this flag the
   * app would show the login screen for a moment before flipping to the
   * dashboard, and every refresh would flash.
   *
   * The initialiser is a FUNCTION, so it runs once rather than on every
   * render. With no token there is nothing to verify, so loading starts false
   * and the effect below does nothing - which also keeps us from calling
   * setState synchronously inside an effect, something React 19 warns about
   * because it causes an extra render pass.
   */
  const [loading, setLoading] = useState(() => Boolean(tokenStore.get()))

  useEffect(() => {
    if (!tokenStore.get()) return

    // A token is only a claim. Ask the server whether it still means anything -
    // the account may have been disabled since it was issued.
    api
      .get('/auth/me')
      .then((res) => setUser(res.data))
      .catch(() => tokenStore.clear())
      .finally(() => setLoading(false))
  }, [])

  const login = useCallback(async (email, password) => {
    try {
      const { data } = await api.post('/auth/login', { email, password })
      tokenStore.set(data.token)
      setUser(data.user)
      return { ok: true }
    } catch (error) {
      return { ok: false, message: errorMessage(error, 'Could not log in.') }
    }
  }, [])



  async function register(payload) {
    try {
      await api.post("/auth/register", payload);
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        message: errorMessage(error),
      };
    }
  }


  const logout = useCallback(() => {
    tokenStore.clear()
    setUser(null)
    // Full reload, not a route change: it guarantees nothing from the previous
    // session survives in memory.
    window.location.replace('/login')
  }, [])

  /**
   * useMemo so this object is not rebuilt on every render. Without it, every
   * component reading the context would re-render whenever ANY parent did,
   * because the value would be a brand-new object each time.
   */
  const value = useMemo(
    () => ({ user, loading, login, register, logout, role: user?.role ?? null }),
    [user, loading, login, logout]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
