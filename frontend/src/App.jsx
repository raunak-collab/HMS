import { Navigate, Route, Routes } from "react-router-dom";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import Layout from "./components/Layout.jsx";
import { rolesFor } from "./lib/permissions.js";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Bookings from "./pages/Bookings.jsx";
import Guests from "./pages/Guests.jsx";
import Rooms from "./pages/Rooms.jsx";
import Billing from "./pages/Billing.jsx";
import Restaurant from "./pages/Restaurant.jsx";
import Menu from "./pages/Menu.jsx";
import Calendar from "./pages/Calendar.jsx";
import Reports from "./pages/Reports.jsx";
import Housekeeping from "./pages/Housekeeping.jsx";
import Inventory from "./pages/Inventory.jsx";
import Maintenance from "./pages/Maintenance.jsx";
import Employees from "./pages/Employees.jsx";
import Users from "./pages/Users.jsx";
import NotFound from "./pages/NotFound.jsx";
import GuestRoute from "./components/GuestRoute.jsx";
import Settings from "./pages/Settings.jsx";

/**
 * The route table.
 *
 * Everything except /login sits inside <ProtectedRoute>, which wraps <Layout>.
 * That nesting is what makes the sidebar and header render once and stay put
 * while the middle of the screen changes.
 *
 * ROLES COME FROM lib/permissions.js, the same table that builds the sidebar.
 * They used to be listed separately here, which meant the menu and the route
 * guards were two copies of one rule - and two copies drift.
 *
 * None of it is security: anyone can edit JavaScript in their own browser, and
 * this table ships to it. The server's requireRole() is the check that holds.
 */
const PAGES = [
  ["/bookings", "bookings", Bookings],
  ["/calendar", "calendar", Calendar],
  ["/guests", "guests", Guests],
  ["/rooms", "rooms", Rooms],
  ["/billing", "billing", Billing],
  ["/reports", "reports", Reports],
  ["/restaurant", "restaurant", Restaurant],
  ["/menu", "menu", Menu],
  ["/housekeeping", "housekeeping", Housekeeping],
  ["/inventory", "inventory", Inventory],
  ["/maintenance", "maintenance", Maintenance],
  ["/employees", "employees", Employees],
  ["/users", "users", Users],
  ["/settings", "settings", Settings],
];

export default function App() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <GuestRoute>
            <Login />
          </GuestRoute>
        }
      />

      <Route
        path="/register"
        element={
          <GuestRoute>
            <Register />
          </GuestRoute>
        }
      />

      <Route
        element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Dashboard />} />

        {PAGES.map(([navPath, routePath, Page]) => (
          <Route
            key={routePath}
            path={routePath}
            element={
              <ProtectedRoute roles={rolesFor(navPath)}>
                <Page />
              </ProtectedRoute>
            }
          />
        ))}

        <Route path="*" element={<NotFound />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
