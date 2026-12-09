import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import {
  Home,
  LayoutDashboard,
  BriefcaseBusiness,
  BedDouble,
  CalendarDays,
  Users,
  CreditCard,
  BarChart3,
  Utensils,
  ClipboardList,
  Package,
  Wrench,
  UserCog,
  Settings,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  Tags,
  Circle,
  DoorOpen,
  LogOut
} from "lucide-react";
import { useAuth } from "../context/useAuth.js";
import { navGroupsFor, navFor } from "../lib/permissions.js";
import { useBranding } from "../context/BrandingContext.jsx";
import { motion, AnimatePresence } from "framer-motion";
import PageTransition from "./PageTransition.jsx";

const NAV_ICONS = {
  dashboard: LayoutDashboard,
  overview: Home,
  checkIn: DoorOpen,
  checkOut: LogOut,
  reservations: ClipboardList,
  calendar: CalendarDays,
  rooms: BedDouble,
  guests: Users,
  restaurant: Utensils,
  menu: ClipboardList,
  housekeeping: ClipboardList,
  inventory: Package,
  maintenance: Wrench,
  billing: CreditCard,
  ratePlans: Tags,
  reports: BarChart3,
  employees: UserCog,
  users: Users,
  settings: Settings,
};

const GROUP_ICONS = {
  frontOffice: BriefcaseBusiness,
  operations: ClipboardList,
  finance: CreditCard,
  administration: Settings,
};

function isPathActive(pathname, to) {
  return pathname === to || (to !== "/" && to !== "/front-office" && pathname.startsWith(`${to}/`));
}

function SidebarLink({ item, collapsed, onNavigate }) {
  const Icon = NAV_ICONS[item.icon] || Circle;
  return (
    <NavLink
      to={item.to}
      end
      onClick={onNavigate}
      title={collapsed ? item.label : undefined}
      className={({ isActive }) => `
        group relative flex min-h-10 items-center gap-3 rounded-xl px-3
        text-[13px] font-semibold transition-all duration-200
        ${collapsed ? "lg:justify-center lg:px-0" : ""}
        ${isActive
          ? "bg-brand-50 text-brand-700 shadow-sm shadow-brand-900/[0.04]"
          : "text-(--text-secondary) hover:bg-(--surface-muted) hover:text-(--text-primary)"
        }
      `}
    >
      {({ isActive }) => (
        <>
          {isActive && <span className="absolute inset-y-2 left-0 w-0.75 rounded-r-full bg-brand-600" />}
          <Icon size={18} strokeWidth={isActive ? 2.2 : 1.8} className="shrink-0" />
          <span className={`${collapsed ? "lg:hidden" : ""} min-w-0 flex-1 truncate`}>{item.label}</span>
          {!collapsed && isActive && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand-600" />}
        </>
      )}
    </NavLink>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem("hms_sidebar_collapsed") === "true";
    } catch {
      return false;
    }
  });
  const [expandedGroup, setExpandedGroup] = useState("front-office");
  const { branding } = useBranding();

  const groups = navGroupsFor(user.role);
  const dashboard = navFor(user.role).find((item) => item.to === "/");
  const activeGroup = groups.find((group) => group.items.some((item) => isPathActive(location.pathname, item.to)));

  useEffect(() => {
    try {
      window.localStorage.setItem("hms_sidebar_collapsed", String(sidebarCollapsed));
    } catch {
      // Sidebar preference is optional; navigation still works without storage.
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (activeGroup) setExpandedGroup(activeGroup.id);
  }, [location.pathname, activeGroup?.id]);

  const closeMenu = () => setMenuOpen(false);
  const confirmLogout = () => {
    setLogoutDialogOpen(false);
    logout();
  };
  const getInitials = (name = "") =>
    name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "U";

  return (
    <div className="flex h-full min-h-screen bg-(--app-bg)">
      <AnimatePresence>
        {menuOpen && (
          <motion.button
            type="button"
            aria-label="Close navigation menu"
            aria-expanded={menuOpen}
            onClick={closeMenu}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-40 bg-slate-950/45 backdrop-blur-[3px] lg:hidden"
          />
        )}
      </AnimatePresence>

      <aside
        className={`
          fixed inset-y-0 left-0 z-50 flex w-68 shrink-0 flex-col
          border-r border-(--border) bg-(--surface)
          transition-[width,transform] duration-300 ease-in-out
          lg:sticky lg:top-0 lg:h-screen lg:translate-x-0
          ${menuOpen ? "translate-x-0" : "-translate-x-full"}
          ${sidebarCollapsed ? "lg:w-19" : "lg:w-68"}
        `}
      >
        {/* Brand and desktop collapse control */}
        <div className={`flex h-18 shrink-0 items-center justify-between border-b border-(--border) px-5 ${sidebarCollapsed ? "lg:justify-center lg:px-0" : ""}`}>
          <div className={`flex min-w-0 items-center gap-3 ${sidebarCollapsed ? "lg:justify-center" : ""}`}>
            {!sidebarCollapsed && <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl border border-brand-200 bg-brand-50 text-lg font-bold text-brand-700 shadow-sm">
              {branding?.logo_url ? (
                <img src={branding.logo_url} alt={`${branding.hotel_name || "Hotel"} logo`} className="h-full w-full object-contain" />
              ) : (branding?.hotel_name?.charAt(0)?.toUpperCase() || "H")}
            </div>}
            <div className={`${sidebarCollapsed ? "lg:hidden" : ""} min-w-0`}>
              <p className="truncate text-[15px] font-bold tracking-tight text-(--text-primary)">{branding?.hotel_name || "HMS"}</p>
              <p className="mt-0.5 text-[9px] font-semibold tracking-[0.13em] text-(--text-secondary)">HOTEL MANAGEMENT</p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSidebarCollapsed((value) => !value)}
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="hidden h-9 w-9 items-center justify-center rounded-lg text-(--text-secondary) transition-colors hover:bg-(--surface-muted) hover:text-(--text-primary) lg:flex"
            >
              {sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            </button>
            <button type="button" onClick={closeMenu} aria-label="Close navigation menu" className="rounded-lg p-2 text-(--text-secondary) hover:bg-(--surface-muted) lg:hidden">
              <X size={19} />
            </button>
          </div>
        </div>

        {/* Hierarchical navigation */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-5">
          <p className={`mb-3 px-3 text-[10px] font-bold uppercase tracking-[0.15em] text-(--text-muted) ${sidebarCollapsed ? "lg:hidden" : ""}`}>Workspace</p>

          {dashboard && (
            <div className="mb-3">
              <SidebarLink item={dashboard} collapsed={sidebarCollapsed} onNavigate={closeMenu} />
            </div>
          )}

          <div className="space-y-2">
            {groups.map((group) => {
              const GroupIcon = GROUP_ICONS[group.icon] || Circle;
              const isActive = group.items.some((item) => isPathActive(location.pathname, item.to));
              const isExpanded = expandedGroup === group.id;
              return (
                <section key={group.id} className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (sidebarCollapsed && !menuOpen) {
                        setSidebarCollapsed(false);
                        setExpandedGroup(group.id);
                      } else {
                        setExpandedGroup((current) => current === group.id ? "" : group.id);
                      }
                    }}
                    title={sidebarCollapsed ? group.label : undefined}
                    aria-expanded={!sidebarCollapsed && isExpanded}
                    className={`
                      flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-left
                      text-[12px] font-bold transition-colors duration-200
                      ${sidebarCollapsed ? "lg:justify-center lg:px-0" : ""}
                      ${isActive ? "text-brand-700" : "text-(--text-secondary) hover:bg-(--surface-muted) hover:text-(--text-primary)"}
                    `}
                  >
                    <GroupIcon size={18} strokeWidth={isActive ? 2.2 : 1.8} className="shrink-0" />
                    <span className={`${sidebarCollapsed ? "lg:hidden" : ""} min-w-0 flex-1 truncate`}>{group.label}</span>
                    <ChevronDown size={15} className={`${sidebarCollapsed ? "lg:hidden" : ""} shrink-0 transition-transform duration-200 ${isExpanded ? "rotate-180" : ""}`} />
                  </button>

                  <AnimatePresence initial={false}>
                    {(!sidebarCollapsed || menuOpen) && isExpanded && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.22, ease: "easeInOut" }}
                        className="overflow-hidden"
                      >
                        <div className="ml-[21px] space-y-1 border-l border-(--border) py-1 pl-3">
                          {group.items.map((item) => (
                            <SidebarLink key={item.to} item={item} collapsed={false} onNavigate={closeMenu} />
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </section>
              );
            })}
          </div>
        </div>

        {/* Sidebar footer */}
        <div className={`shrink-0 border-t border-(--border) p-3 ${sidebarCollapsed ? "lg:px-2" : ""}`}>
          {sidebarCollapsed && (
            <div className="hidden items-center justify-center py-2 lg:flex" title="Hotel Management System">
              <BriefcaseBusiness size={19} className="text-(--text-muted)" />
            </div>
          )}
          <div className={`${sidebarCollapsed ? "lg:hidden" : ""} rounded-xl border border-(--border) bg-(--surface-muted) px-3.5 py-3`}>
            <p className="text-xs font-semibold text-(--text-primary)">Hotel Management System</p>
            <p className="mt-1 text-[11px] text-(--text-secondary)">Manage your hotel operations</p>
          </div>
        </div>
      </aside>

      {/* Main application area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Premium Hotel Workspace Header */}
        <motion.header
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: 0.45,
            ease: [0.22, 1, 0.36, 1],
          }}
          className="
            sticky top-0 z-30 flex h-18 shrink-0 items-center
            justify-between gap-3 border-b border-(--border)
            bg-(--surface)/95 px-4 backdrop-blur-xl
            sm:px-6 lg:px-8
          "
        >
          {/* Left: Hotel identity */}
          <div className="flex min-w-0 items-center gap-3 sm:gap-4 lg:hidden">
            {/* Mobile menu button */}
            <motion.button
              type="button"
              onClick={() => setMenuOpen(true)}
              whileTap={{ scale: 0.94 }}
              aria-label="Open navigation menu"
              aria-expanded={menuOpen}
              className="
                grid h-10 w-10 shrink-0 place-items-center rounded-xl
                border border-(--border) bg-(--surface)
                text-(--text-secondary) shadow-sm
                transition-all duration-200
                hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700
                lg:hidden
              "
            >
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </motion.button>

            {/* Hotel logo */}
            <motion.div
              whileHover={{ y: -2 }}
              transition={{ duration: 0.2 }}
              className="
                relative grid h-11 w-11 shrink-0 place-items-center
                overflow-hidden rounded-xl border border-brand-100
                bg-linear-to-br from-brand-50 to-(--surface)
                text-lg font-bold text-brand-700 shadow-sm
              "
            >
              {branding?.logo_url ? (
                <img
                  src={branding.logo_url}
                  alt={`${branding.hotel_name || "Hotel"} logo`}
                  className="h-full w-full object-contain"
                />
              ) : (
                branding?.hotel_name?.charAt(0)?.toUpperCase() || "H"
              )}
            </motion.div>

            {/* Hotel name and workspace */}
            <div className="min-w-0">
              <h1
                className="
                  max-w-47.5 truncate text-[14px] font-bold
                  leading-tight tracking-tight
                  text-(--text-primary) sm:max-w-65 sm:text-[16px]
                "
              >
                {branding?.hotel_name || "HMS"}
              </h1>

              <div className="mt-1 flex items-center gap-2">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />

                <p
                  className="
                    truncate text-[10px] font-semibold uppercase
                    tracking-[0.13em] text-(--text-secondary)
                    sm:text-[11px]
                  "
                >
                  Management workspace
                </p>
              </div>
            </div>
          </div>

          {/* Right: User account */}
          <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
            {/* Profile */}
            <motion.div
              whileHover={{ y: -1 }}
              transition={{ duration: 0.2 }}
              className="
                flex items-center gap-2.5 rounded-xl
                border border-transparent py-1.5 pl-1.5 pr-2
                transition-colors duration-200
                hover:border-(--border) hover:bg-(--surface-muted)
                sm:gap-3 sm:pl-2.5 sm:pr-3
              "
            >
              {/* User avatar */}
              <div
                className="
                  relative grid h-10 w-10 shrink-0 place-items-center
                  rounded-xl border border-brand-100
                  bg-linear-to-br from-brand-100 via-brand-50 to-(--surface)
                  text-sm font-extrabold tracking-tight text-brand-700
                  shadow-sm
                "
                title={user.full_name}
                aria-label={`User ${user.full_name}`}
              >
                {getInitials(user.full_name)}

                <span
                  className="
                    absolute -bottom-0.5 -right-0.5
                    h-3 w-3 rounded-full border-2 border-(--surface)
                    bg-emerald-500
                  "
                />
              </div>

              {/* User details */}
              <div className="hidden min-w-0 sm:block">
                <p
                  className="
                    max-w-[145px] truncate text-[13px] font-bold
                    leading-tight tracking-tight text-(--text-primary)
                  "
                >
                  {user.full_name}
                </p>

                <p
                  className="
                    mt-1 text-[10px] font-semibold capitalize
                    tracking-[0.08em] text-(--text-secondary)
                  "
                >
                  {user.role}
                </p>
              </div>
            </motion.div>

            {/* Separator */}
            <div className="mx-0.5 hidden h-8 w-px bg-(--border) sm:block" />

            {/* Logout action */}
            <motion.button
              type="button"
              onClick={() => setLogoutDialogOpen(true)}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.96 }}
              transition={{
                type: "spring",
                stiffness: 400,
                damping: 20,
              }}
              className="
                group inline-flex h-10 items-center justify-center gap-2
                rounded-xl border border-(--border)
                bg-(--surface) px-3.5
                text-xs font-bold tracking-tight text-(--text-secondary)
                shadow-sm transition-all duration-200
                hover:border-red-200 hover:bg-red-50 hover:text-red-600
                sm:px-4 sm:text-[13px]
              "
            >
              <svg
                viewBox="0 0 20 20"
                className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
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

              <span className="hidden sm:inline">Sign out</span>
            </motion.button>
          </div>
        </motion.header>

        {/* Page content */}
        <main className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <div className="mx-auto w-full max-w-[1600px]">
            <PageTransition>
              <Outlet />
            </PageTransition>
          </div>
        </main>

        {/* Common Footer */}
        <footer className="relative shrink-0 border-t border-(--border) bg-(--surface) px-4 py-5 sm:px-6 lg:px-8">
          <div className="mx-auto flex w-full max-w-[1600px] flex-col items-center justify-center gap-2 sm:flex-row sm:gap-1.5">
            <span className="text-[11px] font-medium tracking-wide text-(--text-secondary) sm:text-xs">
              Developed and maintained by
            </span>

            <a
              href="https://genmatrixo.co"
              target="_blank"
              rel="noopener noreferrer"
              className="group inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-(--text-primary) transition-colors duration-200 hover:text-brand-600"
            >
              Genmatrixo.co

              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-3.5 w-3.5 opacity-50 transition-all duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100"
                aria-hidden="true"
              >
                <path d="M11 4h5v5" />
                <path d="M16 4 9 11" />
                <path d="M14 11v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4" />
              </svg>
            </a>
          </div>
        </footer>

      </div>

      {/* Logout confirmation modal */}
      <AnimatePresence>
        {logoutDialogOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setLogoutDialogOpen(false)}
            className="
              fixed inset-0 z-[100] flex items-center justify-center
              bg-slate-950/45 p-4 backdrop-blur-[5px]
            "
          >
            <motion.div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="logout-title"
              aria-describedby="logout-description"
              initial={{ opacity: 0, scale: 0.94, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{
                type: "spring",
                stiffness: 350,
                damping: 27,
              }}
              onClick={(event) => event.stopPropagation()}
              className="
                w-full max-w-[410px] overflow-hidden rounded-3xl
                border border-(--border) bg-(--surface)
                p-6 shadow-2xl shadow-slate-950/20 sm:p-7
              "
            >
              {/* Modal icon */}
              <div className="mb-5 grid h-14 w-14 place-items-center rounded-2xl border border-red-100 bg-red-50 text-red-600">
                <svg
                  viewBox="0 0 24 24"
                  className="h-6 w-6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M10 17l5-5-5-5" />
                  <path d="M15 12H3" />
                  <path d="M12 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5" />
                </svg>
              </div>

              {/* Modal content */}
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.17em] text-red-600">
                  Account security
                </p>

                <h2
                  id="logout-title"
                  className="mt-2 text-xl font-bold tracking-tight text-(--text-primary) sm:text-2xl"
                >
                  Sign out of your account?
                </h2>

                <p
                  id="logout-description"
                  className="mt-2 text-sm leading-relaxed text-(--text-secondary)"
                >
                  Are you sure you want to log out? You will need to sign in
                  again to access your hotel workspace.
                </p>
              </div>

              {/* Modal actions */}
              <div className="mt-7 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setLogoutDialogOpen(false)}
                  className="
                    h-11 rounded-xl border border-(--border)
                    bg-(--surface) px-5 text-sm font-semibold
                    text-(--text-secondary)
                    transition-all duration-200
                    hover:bg-(--surface-muted) hover:text-(--text-primary)
                  "
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={confirmLogout}
                  className="
                    h-11 rounded-xl bg-red-600 px-5
                    text-sm font-semibold text-white shadow-sm
                    transition-all duration-200
                    hover:bg-red-700 active:scale-[0.98]
                  "
                >
                  Yes, log out
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
