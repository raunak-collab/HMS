/**
 * Frontend navigation and route visibility. Backend authorization remains the
 * source of truth; these rules only keep the sidebar and route guards aligned.
 */
const ROLE_SETS = {
  frontOffice: [
    "Admin",
    "Manager",
    "Receptionist",
    "Accountant",
    "Restaurant",
    "Housekeeping",
  ],
  checkIn: [
    "Admin",
    "Manager",
    "Receptionist",
    "Accountant",
    "Restaurant",
  ],
  checkOut: [
    "Admin",
    "Manager",
    "Receptionist",
    "Accountant",
    "Restaurant",
  ],
  reservations: [
    "Admin",
    "Manager",
    "Receptionist",
    "Accountant",
    "Restaurant",
  ],
  calendar: ["Admin", "Manager", "Receptionist"],
  roomRack: [
    "Admin",
    "Manager",
    "Receptionist",
    "Housekeeping",
    "Restaurant",
    "Accountant",
  ],
  ratePlans: ["Admin", "Manager"],
  guests: ["Admin", "Manager", "Receptionist", "Accountant"],
  billing: ["Admin", "Manager", "Accountant", "Receptionist"],
  reports: ["Admin", "Manager", "Accountant"],
  restaurant: ["Admin", "Manager", "Restaurant", "Receptionist", "Accountant"],
  menu: ["Admin", "Manager", "Restaurant"],
  housekeeping: ["Admin", "Manager", "Housekeeping", "Receptionist"],
  inventory: ["Admin", "Manager", "Housekeeping", "Restaurant", "Accountant"],
  maintenance: [
    "Admin",
    "Manager",
    "Receptionist",
    "Housekeeping",
    "Restaurant",
    "Accountant",
  ],
  management: ["Admin", "Manager"],
  admin: ["Admin"],
};

// Flat route registry is also used by rolesFor() and the legacy navFor().
export const NAV = [
  {
    to: "/",
    label: "Dashboard",
    icon: "dashboard",
    roles: [
      "Admin",
      "Manager",
      "Receptionist",
      "Housekeeping",
      "Restaurant",
      "Accountant",
    ],
  },
  {
    to: "/rate-plans",
    label: "Rate Plans",
    icon: "ratePlans",
    roles: ROLE_SETS.ratePlans,
  },
  {
    to: "/front-office",
    label: "Front Desk Overview",
    icon: "overview",
    roles: ROLE_SETS.frontOffice,
  },
  {
    to: "/front-office/check-in",
    label: "Check-in Management",
    icon: "checkIn",
    roles: ROLE_SETS.checkIn,
  },
  {
    to: "/front-office/check-out",
    label: "Check-out Management",
    icon: "checkOut",
    roles: ROLE_SETS.checkOut,
  },
  {
    to: "/front-office/check-in-guest",
    label: "Check In Guest",
    icon: "checkInGuest",
    roles: ROLE_SETS.checkIn,
  },
  {
    to: "/front-office/reservation-guest",
    label: "Reservation Guest",
    icon: "reservationGuest",
    roles: ROLE_SETS.reservations,
  },
  {
    to: "/front-office/reservations",
    label: "Reservations",
    icon: "reservations",
    roles: ROLE_SETS.reservations,
  },
  {
    to: "/front-office/calendar",
    label: "Reservation Calendar",
    icon: "calendar",
    roles: ROLE_SETS.calendar,
  },
  {
    to: "/front-office/room-rack",
    label: "Room Rack",
    icon: "rooms",
    roles: ROLE_SETS.roomRack,
  },
  { to: "/guests", label: "Guests", icon: "guests", roles: ROLE_SETS.guests },
  {
    to: "/restaurant",
    label: "Restaurant",
    icon: "restaurant",
    roles: ROLE_SETS.restaurant,
  },
  {
    to: "/menu",
    label: "Menu Management",
    icon: "menu",
    roles: ROLE_SETS.menu,
  },
  {
    to: "/housekeeping",
    label: "Housekeeping",
    icon: "housekeeping",
    roles: ROLE_SETS.housekeeping,
  },
  {
    to: "/inventory",
    label: "Inventory",
    icon: "inventory",
    roles: ROLE_SETS.inventory,
  },
  {
    to: "/maintenance",
    label: "Maintenance",
    icon: "maintenance",
    roles: ROLE_SETS.maintenance,
  },
  {
    to: "/billing",
    label: "Billing & Payments",
    icon: "billing",
    roles: ROLE_SETS.billing,
  },
  {
    to: "/reports",
    label: "Reports & Analytics",
    icon: "reports",
    roles: ROLE_SETS.reports,
  },
  {
    to: "/employees",
    label: "Employees",
    icon: "employees",
    roles: ROLE_SETS.management,
  },
  {
    to: "/users",
    label: "User Accounts",
    icon: "users",
    roles: ROLE_SETS.management,
  },
  {
    to: "/settings",
    label: "Hotel Settings",
    icon: "settings",
    roles: ROLE_SETS.admin,
  },
];

const byPath = Object.fromEntries(NAV.map((item) => [item.to, item]));

/** Hierarchical sidebar groups. Items reference the same route definitions. */
export const NAV_GROUPS = [
  {
    id: "front-office",
    label: "Front Office",
    icon: "frontOffice",
    description: "Daily front desk and room operations",
    paths: [
      "/front-office",
      "/front-office/check-in",
      "/front-office/check-in-guest",
      "/front-office/check-out",
      "/front-office/room-rack",
    ],
  },
  {
    id: "reservations",
    label: "Reservations",
    icon: "reservations",
    description: "Guest reservations and availability",
    paths: [
      "/front-office/reservations",
      "/front-office/reservation-guest",
      "/front-office/calendar",
    ],
  },
  {
    id: "finance",
    label: "Finance & Insights",
    icon: "finance",
    description: "Payments and performance",
    paths: ["/billing", "/rate-plans", "/reports"],
  },
  {
    id: "operations",
    label: "Hotel Operations",
    icon: "operations",
    description: "Guest and service operations",
    paths: [
      "/guests",
      "/restaurant",
      "/menu",
      "/housekeeping",
      "/inventory",
      "/maintenance",
    ],
  },
  {
    id: "administration",
    label: "Administration",
    icon: "administration",
    description: "People and hotel configuration",
    paths: ["/employees", "/users", "/settings"],
  },
];

export function navGroupsFor(role) {
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.paths
      .map((path) => byPath[path])
      .filter((item) => item?.roles.includes(role)),
  })).filter((group) => group.items.length > 0);
}

/** Flat navigation remains available for any existing consumers. */
export function navFor(role) {
  return NAV.filter((item) => item.roles.includes(role));
}

/** Route guard permissions. */
export function rolesFor(path) {
  const entry = byPath[path];
  if (!entry) {
    throw new Error(`No permissions defined for "${path}" - add it to NAV.`);
  }
  return entry.roles;
}
