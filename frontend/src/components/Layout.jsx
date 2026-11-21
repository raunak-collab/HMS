
import { NavLink, Outlet } from 'react-router-dom'
import { useState } from 'react'
import { useAuth } from '../context/useAuth.js'
import { navFor } from '../lib/permissions.js'

export default function Layout() {
  const { user, logout } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)

  // Navigation remains role-based, as in the original implementation.
  const links = navFor(user.role)

  const closeMenu = () => setMenuOpen(false)

  const getInitials = (name = '') =>
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('') || 'U'

  return (
    <div className="flex h-full min-h-screen bg-slate-50">
      {/* Mobile backdrop */}
      {menuOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={closeMenu}
          className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-[2px] lg:hidden"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`
          fixed inset-y-0 left-0 z-50 flex w-65 shrink-0 flex-col
          border-r border-slate-200/80 bg-white
          transition-transform duration-300 ease-in-out
          lg:static lg:z-auto lg:translate-x-0
          ${menuOpen ? 'translate-x-0' : '-translate-x-full'}
        `}
      >
        {/* Brand */}
        <div className="flex h-18 shrink-0 items-center justify-between border-b border-slate-100 px-6">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-700 text-lg font-bold text-white shadow-sm shadow-brand-700/20">
              H
            </div>

            <div>
              <p className="text-base font-bold tracking-tight text-slate-900">
                HMS
              </p>
              <p className="text-[11px] font-medium tracking-wide text-slate-400">
                HOTEL MANAGEMENT
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeMenu}
            aria-label="Close navigation menu"
            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 lg:hidden"
          >
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="m18 6-12 12M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Navigation */}
        <div className="flex-1 overflow-y-auto px-4 py-6">
          <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
            Workspace
          </p>

          <nav className="flex flex-col gap-1">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.to === '/'}
                onClick={closeMenu}
                className={({ isActive }) =>
                  `
                    group flex items-center gap-3 rounded-xl px-3.5 py-2.5
                    text-[13px] font-semibold
                    transition-all duration-200
                    ${
                      isActive
                        ? 'bg-brand-50 text-brand-700 shadow-sm shadow-brand-900/[0.03]'
                        : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900'
                    }
                  `
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={`
                        h-1.5 w-1.5 shrink-0 rounded-full transition-colors
                        ${
                          isActive
                            ? 'bg-brand-600'
                            : 'bg-slate-300 group-hover:bg-slate-500'
                        }
                      `}
                    />

                    <span className="min-w-0 flex-1 truncate">
                      {link.label}
                    </span>

                    <svg
                      viewBox="0 0 20 20"
                      width="15"
                      height="15"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      className={`
                        shrink-0 transition-all duration-200
                        ${
                          isActive
                            ? 'translate-x-0 opacity-100'
                            : '-translate-x-1 opacity-0 group-hover:translate-x-0 group-hover:opacity-50'
                        }
                      `}
                    >
                      <path d="m7 4 6 6-6 6" />
                    </svg>
                  </>
                )}
              </NavLink>
            ))}
          </nav>
        </div>

        {/* Sidebar footer */}
        <div className="shrink-0 border-t border-slate-100 p-4">
          <div className="rounded-xl bg-slate-50 px-3.5 py-3">
            <p className="text-xs font-semibold text-slate-700">
              Hotel Management System
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              Manage your hotel operations
            </p>
          </div>
        </div>
      </aside>

      {/* Main application area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header */}
        <header className="sticky top-0 z-30 flex h-18 shrink-0 items-center justify-between border-b border-slate-200/80 bg-white/95 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          {/* Mobile menu button */}
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={menuOpen}
            className="rounded-xl border border-slate-200 p-2.5 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 lg:hidden"
          >
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>

          {/* Header identity */}
          <div className="hidden sm:block">
            <p className="text-sm font-semibold text-slate-800">
              Hotel Operations
            </p>
            <p className="mt-0.5 text-xs text-slate-400">
              Management workspace
            </p>
          </div>

          {/* User section */}
          <div className="ml-auto flex items-center gap-3 sm:gap-4">
            <div className="hidden text-right sm:block">
              <p className="max-w-45 truncate text-sm font-semibold text-slate-800">
                {user.full_name}
              </p>
              <p className="mt-0.5 text-xs capitalize text-slate-400">
                {user.role}
              </p>
            </div>

            <div
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-brand-100 bg-brand-50 text-sm font-bold text-brand-700"
              aria-label={`User ${user.full_name}`}
              title={user.full_name}
            >
              {getInitials(user.full_name)}
            </div>

            <div className="h-8 w-px bg-slate-200" />

            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition-all duration-200 hover:border-red-200 hover:bg-red-50 hover:text-red-600 sm:px-3.5 sm:text-sm"
            >
              <svg
                viewBox="0 0 20 20"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M8 3H4.5A1.5 1.5 0 0 0 3 4.5v11A1.5 1.5 0 0 0 4.5 17H8" />
                <path d="M12 6l4 4-4 4M16 10H7" />
              </svg>

              <span className="hidden xs:inline">Log out</span>
            </button>
          </div>
        </header>

        {/* Page content */}
        <main className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <div className="mx-auto w-full max-w-[1600px]">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
