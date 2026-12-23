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
  LogOut,
  Sun,
  ConciergeBell,
  CalendarCheck,
  WalletCards,
  ClipboardCheck,
  Building2,
  UserCheck,
  CalendarPlus,
  Moon,
} from "lucide-react";
import { useAuth } from "../context/useAuth.js";
import { navGroupsFor, navFor } from "../lib/permissions.js";
import { useBranding } from "../context/BrandingContext.jsx";
import { motion, AnimatePresence } from "framer-motion";
import PageTransition from "./PageTransition.jsx";
import HMSGuideAssistant from "./HMSGuideAssistant.jsx";

const NAV_ICONS = {
  dashboard: LayoutDashboard,
  overview: Home,
  checkIn: UserCheck,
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
  checkInGuest: DoorOpen,
  reservationGuest: CalendarPlus,
};

const GROUP_ICONS = {
  frontOffice: ConciergeBell,
  reservations: CalendarCheck,
  finance: WalletCards,
  operations: ClipboardCheck,
  administration: Building2,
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
        group relative flex min-h-11 items-center gap-1.5
        overflow-hidden rounded-xl border px-3.5
        text-[13px] leading-none
        transition-[background-color,border-color,color,box-shadow,transform]
        duration-300 ease-out
        ${collapsed ? "lg:justify-center lg:px-0" : ""}

        ${isActive
          ? "border-white/15 bg-(--sidebar-active-bg) font-bold tracking-[0.015em] text-(--sidebar-active-text) shadow-[0_4px_14px_rgba(0,0,0,0.12)]"
          : "border-transparent font-medium tracking-[0.01em] text-(--sidebar-text) hover:translate-x-0.5 hover:border-white/10 hover:bg-(--sidebar-hover) hover:text-white"
        }
      `}
    >
      {({ isActive }) => (
        <>
          {/* Active indicator */}
          {isActive && (
            <motion.span
              layoutId="hms-sidebar-active-indicator"
              className="
                absolute inset-y-2 left-0 w-0.75
                rounded-r-full bg-white
                shadow-[0_0_10px_rgba(255,255,255,0.65)]
              "
              transition={{
                type: "spring",
                stiffness: 420,
                damping: 32,
              }}
            />
          )}

          {/* Icon */}
          <motion.span
            animate={{
              scale: isActive ? 1.06 : 1,
            }}
            transition={{
              type: "spring",
              stiffness: 400,
              damping: 25,
            }}
            className={`
              grid h-7 w-7 shrink-0 place-items-center
              rounded-lg transition-colors duration-300
              ${isActive
                ? "bg-white/15 text-white"
                : "text-white/65 group-hover:bg-white/10 group-hover:text-white"
              }
            `}
          >
            <Icon
              size={18}
              strokeWidth={isActive ? 2.3 : 1.9}
            />
          </motion.span>

          {/* Navigation label */}
          <span
            className={`
              ${collapsed ? "lg:hidden" : ""}
              min-w-0 flex-1 truncate
              transition-all duration-300
              ${isActive
                ? "translate-x-0.5"
                : "group-hover:translate-x-0.5"
              }
            `}
          >
            {item.label}
          </span>

          {/* Active indicator dot */}
          {!collapsed && isActive && (
            <motion.span
              initial={{ opacity: 0, scale: 0 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.25 }}
              className="
                h-1.5 w-1.5 shrink-0 rounded-full
                bg-white
                shadow-[0_0_8px_rgba(255,255,255,0.7)]
              "
            />
          )}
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

  const textSizeLevels = ["small", "normal", "large", "larger"];

  const [textSize, setTextSize] = useState(() => {
    try {
      const saved = localStorage.getItem("hms_text_size");
      return textSizeLevels.includes(saved) ? saved : "normal";
    } catch {
      return "normal";
    }
  });

  const changeTextSize = (direction) => {
    setTextSize((current) => {
      const currentIndex = textSizeLevels.indexOf(current);
      const nextIndex = Math.max(
        0,
        Math.min(textSizeLevels.length - 1, currentIndex + direction)
      );

      return textSizeLevels[nextIndex];
    });
  };

  const [expandedGroup, setExpandedGroup] = useState("front-office");

  const {
    branding,
    themeMode,
    toggleTheme,
  } = useBranding();

  const isDarkMode = themeMode === "dark";

  const groups = navGroupsFor(user.role);
  const dashboard = navFor(user.role).find((item) => item.to === "/");
  const activeGroup = groups.find((group) =>
    group.items.some((item) => isPathActive(location.pathname, item.to))
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(
        "hms_sidebar_collapsed",
        String(sidebarCollapsed)
      );
    } catch {
      // Sidebar preference is optional.
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    document.documentElement.dataset.hmsTextSize = textSize;

    try {
      localStorage.setItem("hms_text_size", textSize);
    } catch {
      // Accessibility preference is optional.
    }
  }, [textSize]);

  useEffect(() => {
    if (activeGroup) {
      setExpandedGroup(activeGroup.id);
    }
  }, [location.pathname, activeGroup?.id]);

  const closeMenu = () => setMenuOpen(false);

  const confirmLogout = () => {
    setLogoutDialogOpen(false);
    logout();
  };

  const getInitials = (name = "") =>
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "U";

  return (
    <div className="flex min-h-screen bg-(--app-bg)">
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
          border-r border-(--sidebar-border) bg-(--sidebar-bg)
          transition-[width,transform] duration-300 ease-in-out
          lg:sticky lg:top-0 lg:h-screen lg:translate-x-0
          ${menuOpen ? "translate-x-0" : "-translate-x-full"}
          ${sidebarCollapsed ? "lg:w-19" : "lg:w-70"}
        `}
      >
        {/* Brand and desktop collapse control */}
        <div
          className={`relative flex h-18 shrink-0 items-center justify-between border-b border-(--sidebar-border) px-5 ${sidebarCollapsed ? "lg:justify-center lg:px-0" : ""}`}
        >
          <div
            className={`flex min-w-0 items-center gap-3 ${sidebarCollapsed ? "lg:justify-center" : ""
              }`}
          >
            {!sidebarCollapsed && (
              <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl border border-white bg-brand-50 text-lg font-bold text-brand-700 shadow-sm">
                {branding?.logo_url ? (
                  <img
                    src={branding.logo_url}
                    alt={`${branding.hotel_name || "Hotel"} logo`}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  branding?.hotel_name?.charAt(0)?.toUpperCase() || "H"
                )}
              </div>
            )}

            <div className={`${sidebarCollapsed ? "lg:hidden" : ""} min-w-0`}>
              <p className="truncate text-[15px] font-bold tracking-tight text-white!">
                {branding?.hotel_name || "HMS"}
              </p>
              <p className="mt-0.5 text-[9px] font-semibold tracking-[0.13em] text-white!">
                HOTEL MANAGEMENT
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSidebarCollapsed((value) => !value)}
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="hidden h-9 w-9 items-center justify-center rounded-lg text-white transition-colors hover:bg-(--surface-muted) hover:text-(--text-primary) lg:flex"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen size={18} />
              ) : (
                <PanelLeftClose size={18} />
              )}
            </button>

            <button
              type="button"
              onClick={closeMenu}
              aria-label="Close navigation menu"
              className="rounded-lg p-2 text-(--text-secondary) hover:bg-(--surface-muted) lg:hidden"
            >
              <X size={19} />
            </button>
          </div>
        </div>

        {/* Hierarchical navigation */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-5">
          <p
            className={`
    mb-3 flex items-center gap-2
    px-3 text-[10px] font-extrabold
    uppercase tracking-[0.19em]
    text-white!
    ${sidebarCollapsed ? "lg:hidden" : ""}
  `}
          >
            <span className="h-px w-4 rounded-full bg-white/35" />
            Workspace
            <span className="h-px flex-1 bg-white/15" />
          </p>

          {dashboard && (
            <div className="mb-3">
              <SidebarLink
                item={dashboard}
                collapsed={sidebarCollapsed}
                onNavigate={closeMenu}
              />
            </div>
          )}

          <div className="space-y-2">
            {groups.map((group) => {
              const GroupIcon = GROUP_ICONS[group.icon] || Circle;
              const isActive = group.items.some((item) =>
                isPathActive(location.pathname, item.to)
              );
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
                        setExpandedGroup((current) =>
                          current === group.id ? "" : group.id
                        );
                      }
                    }}
                    title={sidebarCollapsed ? group.label : undefined}
                    aria-expanded={!sidebarCollapsed && isExpanded}
                    className={`
                      flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-left
                      font-bold transition-colors duration-200
                      ${sidebarCollapsed ? "lg:justify-center lg:px-0" : ""}
                      ${isActive
                        ? "bg-(--sidebar-hover) text-white"
                        : "text-(--sidebar-muted) hover:bg-(--sidebar-hover) hover:text-white"
                      }
                    `}
                  >
                    <GroupIcon
                      size={18}
                      strokeWidth={isActive ? 2.2 : 1.8}
                      className="shrink-0 text-current"
                    />

                    <span
                      className={`${sidebarCollapsed ? "lg:hidden" : ""
                        } min-w-0 flex-1 truncate`}
                    >
                      {group.label}
                    </span>

                    <ChevronDown
                      size={15}
                      className={`${sidebarCollapsed ? "lg:hidden" : ""
                        } shrink-0 transition-transform duration-200 ${isExpanded ? "rotate-180" : ""
                        }`}
                    />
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
                        <div className="ml-5.25 space-y-1 border-l border-white/15 py-1 pl-3">
                          {group.items.map((item) => (
                            <SidebarLink
                              key={item.to}
                              item={item}
                              collapsed={false}
                              onNavigate={closeMenu}
                            />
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
        <div
          className={`relative shrink-0 border-t border-(--sidebar-border) p-3 ${sidebarCollapsed ? "lg:px-2" : ""}`}
        >
          {sidebarCollapsed && (
            <div
              className="hidden items-center justify-center py-2 lg:flex"
              title="Hotel Management System"
            >
              <BriefcaseBusiness size={19} className="text-white" />
            </div>
          )}

          <div
            className={`${sidebarCollapsed ? "lg:hidden" : ""
              } rounded-xl border border-white/10 bg-white/8 px-3.5 py-3`}
          >
            <p className="text-xs font-semibold text-white!">
              Hotel Management System
            </p>
            <p className="mt-1 text-[11px] text-white!">
              Manage your hotel operations
            </p>
          </div>
        </div>
      </aside>

      {/* Main application area */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">

        {/* Premium Hotel Workspace Header */}
        <motion.header
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: 0.45,
            ease: [0.22, 1, 0.36, 1],
          }}
          className="
    sticky top-0 z-30 isolate
    flex flex-row h-18 shrink-0 items-center
    justify-between gap-3
   border-b border-(--header-border) hms-premium-divider
    bg-(--header-surface)/90
    px-4
    shadow-[var(--header-shadow)]
    backdrop-blur-2xl
    sm:px-6 lg:px-8
  "
        >
          {/* Decorative brand glow */}
          <div
            className="
      pointer-events-none absolute inset-0 -z-10 overflow-hidden
    "
            style={{
              background: `
        radial-gradient(
          ellipse at 5% 0%,
          var(--header-glow-primary),
          transparent 48%
        ),
        radial-gradient(
          ellipse at 95% 100%,
          var(--header-glow-accent),
          transparent 42%
        )
      `,
            }}
          />

          {/* Bottom gradient line */}
          <div
            className="
      pointer-events-none absolute inset-x-0 bottom-0
      h-px opacity-70
    "
            style={{
              background:
                "linear-gradient(90deg, transparent, var(--hotel-primary), var(--hotel-accent), transparent)",
            }}
          />

          {/* Left: Hotel identity */}
          <div className="flex min-w-0 items-center gap-3 sm:gap-4 lg:hidden">
            <motion.button
              type="button"
              onClick={() => setMenuOpen(true)}
              whileTap={{ scale: 0.94 }}
              aria-label="Open navigation menu"
              aria-expanded={menuOpen}
              className="
        grid h-10 w-10 shrink-0 place-items-center
        rounded-xl border border-(--border)
        bg-(--surface) text-(--text-secondary)
        shadow-sm transition-all duration-200
        hover:border-(--border-accent)
        hover:bg-(--surface-brand)
        hover:text-(--hotel-primary)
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

            <motion.div
              whileHover={{ y: -2, scale: 1.04 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
              className="
    relative grid h-11 w-11 shrink-0 place-items-center
    overflow-hidden rounded-2xl
    p-[2px]
    shadow-[0_4px_14px_color-mix(in_srgb,var(--hotel-primary)_22%,transparent)]
  "
              style={{
                background: "linear-gradient(135deg, var(--hotel-primary), var(--hotel-accent), var(--hotel-primary))",
              }}
            >
              <div
                className="
      relative grid h-full w-full place-items-center
      overflow-hidden rounded-[14px]
      bg-(--surface-raised)
      text-lg font-extrabold text-(--hotel-primary)
    "
              >
                {branding?.logo_url ? (
                  <img
                    src={branding.logo_url}
                    alt={`${branding.hotel_name || "Hotel"} logo`}
                    className="h-full w-full object-contain p-1"
                  />
                ) : (
                  <span
                    className="grid h-full w-full place-items-center"
                    style={{
                      background: "linear-gradient(145deg, var(--surface-brand), var(--surface-raised))",
                    }}
                  >
                    {branding?.hotel_name?.charAt(0)?.toUpperCase() || "H"}
                  </span>
                )}
              </div>
            </motion.div>

            <div className="min-w-0">
              <h1
                className="
          max-w-47.5 truncate
          text-[14px] font-bold leading-tight
          tracking-tight text-(--text-primary)
          sm:max-w-65 sm:text-[16px]
        "
              >
                {branding?.hotel_name || "HMS"}
              </h1>

              <div className="mt-1 flex items-center gap-2">
                <span
                  className="
            h-1.5 w-1.5 shrink-0 rounded-full
            bg-(--hotel-accent)
            shadow-[0_0_7px_var(--header-glow-accent)]
          "
                />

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

          {/* Right: Workspace controls */}
          <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">

            {/* Theme toggle */}
            <motion.button
              type="button"
              onClick={toggleTheme}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.94 }}
              aria-label={`Switch to ${isDarkMode ? "light" : "dark"} mode`}
              aria-pressed={isDarkMode}
              title={`Switch to ${isDarkMode ? "light" : "dark"} mode`}
              className="
        grid h-10 w-10 shrink-0 place-items-center
        rounded-xl border border-(--border)
        bg-(--surface) text-(--text-secondary)
        shadow-sm transition-all duration-200
        hover:border-(--border-accent)
        hover:bg-(--surface-brand)
        hover:text-(--hotel-primary)
      "
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={themeMode}
                  initial={{ opacity: 0, rotate: -35, scale: 0.7 }}
                  animate={{ opacity: 1, rotate: 0, scale: 1 }}
                  exit={{ opacity: 0, rotate: 35, scale: 0.7 }}
                  transition={{ duration: 0.18 }}
                  className="grid place-items-center"
                >
                  {isDarkMode ? <Sun size={19} /> : <Moon size={19} />}
                </motion.span>
              </AnimatePresence>
            </motion.button>

            {/* Text size controls */}
            <div
              role="group"
              aria-label="Application text size"
              className="
        inline-flex shrink-0 items-center gap-0.5
        rounded-xl border border-(--border)
        bg-(--surface-muted) p-1 shadow-sm
      "
            >
              <button
                type="button"
                onClick={() => changeTextSize(-1)}
                disabled={textSize === "small"}
                aria-label="Decrease application text size"
                title="Decrease text size"
                className="
          grid h-8 w-9 place-items-center rounded-lg
          text-sm font-bold text-(--text-secondary)
          transition-all duration-200
          hover:bg-(--surface) hover:text-(--hotel-primary)
          disabled:cursor-not-allowed disabled:opacity-35
        "
              >
                A−
              </button>

              <button
                type="button"
                onClick={() => setTextSize("normal")}
                aria-label="Reset application text size"
                aria-pressed={textSize === "normal"}
                title="Reset text size"
                className={`
          grid h-8 w-9 place-items-center rounded-lg
          text-sm font-bold transition-all duration-200
          ${textSize === "normal"
                    ? "bg-(--surface) text-(--hotel-primary) shadow-sm"
                    : "text-(--text-secondary) hover:bg-(--surface) hover:text-(--text-primary)"
                  }
        `}
              >
                A
              </button>

              <button
                type="button"
                onClick={() => changeTextSize(1)}
                disabled={textSize === "larger"}
                aria-label="Increase application text size"
                title="Increase text size"
                className="
          grid h-8 w-9 place-items-center rounded-lg
          text-base font-extrabold text-(--text-secondary)
          transition-all duration-200
          hover:bg-(--surface) hover:text-(--hotel-primary)
          disabled:cursor-not-allowed disabled:opacity-35
        "
              >
                A+
              </button>
            </div>

            {/* HMS workflow guidance assistant */}
            <HMSGuideAssistant role={user?.role} />

            {/* User profile */}
            <motion.div
              whileHover={{ y: -1 }}
              transition={{ duration: 0.2 }}
              className="
        flex items-center gap-2.5
        rounded-xl border border-transparent
        py-1.5 pl-1.5 pr-2
        transition-all duration-200
        hover:border-(--border)
        hover:bg-(--surface-muted)
        sm:gap-3 sm:pl-2.5 sm:pr-3
      "
            >
              <div
                className="
          relative grid h-10 w-10 shrink-0
          place-items-center rounded-xl
          border border-(--border-accent)
          bg-(--surface-brand)
          text-sm font-extrabold tracking-tight
          text-(--hotel-primary)
          shadow-sm
        "
                title={user.full_name}
                aria-label={`User ${user.full_name}`}
              >
                {getInitials(user.full_name)}

                <span
                  className="
            absolute -bottom-0.5 -right-0.5
            h-3 w-3 rounded-full
            border-2 border-(--surface)
            bg-emerald-500
          "
                />
              </div>

              <div className="hidden min-w-0 sm:block">
                <p
                  className="
            max-w-36.25 truncate text-[13px]
            font-bold leading-tight tracking-tight
            text-(--text-primary)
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

            {/* Divider */}
            <div className="mx-0.5 hidden h-8 w-px bg-(--border) sm:block" />

            {/* Logout */}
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
        text-[13px] font-bold tracking-tight
        text-(--text-secondary)
        shadow-sm transition-all duration-200
        hover:border-red-300 hover:bg-red-50
        hover:text-red-600
        sm:px-4
      "
            >
              <LogOut
                size={16}
                className="transition-transform duration-200 group-hover:translate-x-0.5"
              />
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

        {/* Premium Common Footer */}
        <footer
          className="
    relative isolate mt-auto shrink-0
    overflow-hidden
    border-t border-(--footer-border) hms-premium-divider
    bg-(--footer-bg)
    px-4 py-5
    sm:px-6 lg:px-8
  "
        >
          {/* Subtle branded top accent */}
          <div
            className="
      pointer-events-none absolute inset-x-0 top-0 h-px
      bg-linear-to-r
      from-transparent
      via-(--hotel-accent)
      to-transparent
      opacity-70
    "
          />

          {/* Soft decorative brand glow */}
          <div
            className="
      pointer-events-none absolute -top-16 left-1/2
      h-32 w-72 -translate-x-1/2 rounded-full
      bg-(--hotel-primary)
      opacity-[0.07] blur-3xl
    "
          />

          <div
            className="
      relative mx-auto flex w-full max-w-[1600px]
      flex-col items-center justify-between gap-3
      sm:flex-row
    "
          >
            {/* Left: Brand identity */}
            <div className="flex items-center gap-3">
              <div
                className="
          grid h-8 w-8 shrink-0 place-items-center
          rounded-lg border border-white/10
          bg-white/[0.07]
          text-(--sidebar-text)
        "
              >
                <BriefcaseBusiness size={15} strokeWidth={2} />
              </div>

              <div className="flex flex-col gap-0.5">
                <span
                  className="
            text-[11px] font-bold
            tracking-[0.025em]
            text-(--sidebar-text)
          "
                >
                  Hotel Management System
                </span>

                <span
                  className="
            text-[10px] font-medium
            tracking-[0.035em]
            text-(--sidebar-muted)
          "
                >
                  Hotel operations workspace
                </span>
              </div>
            </div>

            {/* Right: Developer credit */}
            <div
              className="
        flex flex-wrap items-center justify-center
        gap-1.5 text-[11px]
        sm:justify-end
      "
            >
              <span
                className="
          font-medium tracking-wide
          text-(--sidebar-muted)
        "
              >
                Developed and maintained by
              </span>

              <motion.a
                href="https://genmatrixo.co"
                target="_blank"
                rel="noopener noreferrer"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                transition={{
                  type: "spring",
                  stiffness: 400,
                  damping: 24,
                }}
                className="
          group inline-flex items-center gap-1.5
          rounded-md px-1.5 py-1
          font-bold tracking-[0.025em]
          text-(--sidebar-text)
          transition-all duration-300
          hover:bg-white/[0.08]
          hover:text-(--hotel-accent)
        "
              >
                Genmatrixo.co

                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="
            h-3.5 w-3.5 opacity-55
            transition-all duration-300
            group-hover:-translate-y-0.5
            group-hover:translate-x-0.5
            group-hover:opacity-100
          "
                  aria-hidden="true"
                >
                  <path d="M11 4h5v5" />
                  <path d="M16 4 9 11" />
                  <path d="M14 11v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4" />
                </svg>
              </motion.a>
            </div>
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
              fixed inset-0 z-100 flex items-center justify-center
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
                w-full max-w-102.5 overflow-hidden rounded-3xl
                border border-(--border) bg-(--surface)
                p-6 shadow-2xl shadow-slate-950/20 sm:p-7
              "
            >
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