/**
 * Which roles may see which section - the ONE place the frontend says so.
 *
 * IMPORTANT: this is for the MENU and the ROUTES, not for security. Hiding a
 * link stops a receptionist stumbling into a page that will only 403 - it does
 * not stop anyone who types the URL, and it is not meant to. The real check
 * lives in requireRole() on the server, where the user cannot edit it, and
 * test-authz.js proves it for all 59 endpoints.
 *
 * Frontend permissions are a convenience. Backend permissions are the rule.
 *
 * WHY ONE TABLE: the sidebar and the route guards used to keep separate lists
 * of the same thing. Two copies of a rule drift, and the drift shows up as a
 * menu item that leads to "Not allowed" - or worse, a page reachable from the
 * menu that the route guard blocks. One table, read by both.
 */
export const NAV = [
  { to: "/",             label: "Dashboard",    roles: ["Admin", "Manager", "Receptionist", "Housekeeping", "Restaurant", "Accountant"] },
  { to: "/bookings",     label: "Bookings",     roles: ["Admin", "Manager", "Receptionist", "Accountant", "Restaurant"] },
  { to: "/calendar",     label: "Calendar",     roles: ["Admin", "Manager", "Receptionist"] },
  { to: "/guests",       label: "Guests",       roles: ["Admin", "Manager", "Receptionist", "Accountant"] },
  { to: "/rooms",        label: "Rooms",        roles: ["Admin", "Manager", "Receptionist", "Housekeeping", "Restaurant", "Accountant"] },
  { to: "/billing",      label: "Billing",      roles: ["Admin", "Manager", "Accountant", "Receptionist"] },
  { to: "/reports",      label: "Reports",      roles: ["Admin", "Manager", "Accountant"] },
  { to: "/restaurant",   label: "Restaurant",   roles: ["Admin", "Manager", "Restaurant", "Receptionist", "Accountant"] },
  { to: "/menu",         label: "Menu",         roles: ["Admin", "Manager", "Restaurant"] },
  { to: "/housekeeping", label: "Housekeeping", roles: ["Admin", "Manager", "Housekeeping", "Receptionist"] },
  { to: "/inventory",    label: "Inventory",    roles: ["Admin", "Manager", "Housekeeping", "Restaurant", "Accountant"] },
  { to: "/maintenance",  label: "Maintenance",  roles: ["Admin", "Manager", "Receptionist", "Housekeeping", "Restaurant", "Accountant"] },
  { to: "/employees",    label: "Employees",    roles: ["Admin", "Manager"] },
  { to: "/users",        label: "Users",        roles: ["Admin", "Manager"] },
];

/** The sidebar for one role. */
export function navFor(role) {
  return NAV.filter((item) => item.roles.includes(role));
}

/**
 * The roles allowed at one path - used by the route guards, so a route and its
 * menu item can never disagree about who may be there.
 */
export function rolesFor(path) {
  const entry = NAV.find((item) => item.to === path);
  if (!entry) {
    // A route with no menu entry is a mistake, not a free pass.
    throw new Error(`No permissions defined for "${path}" - add it to NAV.`);
  }
  return entry.roles;
}
