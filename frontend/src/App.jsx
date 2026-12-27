import { Navigate, Route, Routes } from "react-router-dom";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import Layout from "./components/Layout.jsx";
import { rolesFor } from "./lib/permissions.js";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Reservation from "./pages/Reservation.jsx";
import FrontOffice from "./pages/FrontOffice.jsx";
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
import UsersScreen from "./pages/Users.jsx";
import NotFound from "./pages/NotFound.jsx";
import GuestRoute from "./components/GuestRoute.jsx";
import Settings from "./pages/Settings.jsx";
import RatePlans from "./pages/RatePlans.jsx";
import CheckIn from "./pages/CheckIn.jsx";
import CheckOut from "./pages/CheckOut.jsx";
import PublicHotel from "./pages/public-booking/PublicHotel.jsx";
import PublicReservationLookup from "./pages/public-booking/PublicReservationLookup.jsx";
import CheckInGuest from "./pages/CheckInGuest.jsx";
import ReservationGuest from "./pages/ReservationGuest.jsx";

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
  ["/front-office", FrontOffice],
  ["/front-office/check-in", CheckIn],
  ["/front-office/check-out", CheckOut],
  ["/front-office/check-in-guest", CheckInGuest],
  ["/front-office/reservation-guest", ReservationGuest],
  ["/front-office/reservations", Reservation],
  ["/front-office/calendar", Calendar],
  ["/front-office/room-rack", Rooms],
  ["/guests", Guests],
  ["/billing", Billing],
  ["/rate-plans", RatePlans],
  ["/reports", Reports],
  ["/restaurant", Restaurant],
  ["/menu", Menu],
  ["/housekeeping", Housekeeping],
  ["/inventory", Inventory],
  ["/maintenance", Maintenance],
  ["/employees", Employees],
  ["/users", UsersScreen],
  ["/settings", Settings],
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

      <Route path="/book/:slug" element={<PublicHotel />} />
      <Route path="/book/:slug/rooms" element={<PublicHotel />} />
      <Route
        path="/book/:slug/lookup"
        element={<PublicReservationLookup />}
      />

      <Route
        element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Dashboard />} />
        <Route path="bookings" element={<Navigate to="/front-office/reservations" replace />} />
        <Route path="calendar" element={<Navigate to="/front-office/calendar" replace />} />
        <Route path="rooms" element={<Navigate to="/front-office/room-rack" replace />} />

        {PAGES.map(([path, Page]) => (
          <Route
            key={path}
            path={path}
            element={
              <ProtectedRoute roles={rolesFor(path)}>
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
