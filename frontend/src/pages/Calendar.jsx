
/**
 * Reservation Calendar + Availability Search.
 *
 * Two read-only views over data the system already has:
 *
 *  - CALENDAR: a room-wise timeline. Rooms are lanes (from GET /rooms, so empty
 *    rooms still show), bars are non-cancelled bookings overlapping the window
 *    (from GET /bookings/calendar). Bars are drawn on the half-open
 *    [check_in, check_out) interval - the checkout day is a turnover day, so a
 *    departure and a same-day arrival sit flush without overlapping. Bars that
 *    run past the window edges are clipped.
 *
 *  - AVAILABILITY: check-in / check-out / guests / room type -> the rooms free
 *    for that range, straight from GET /rooms/available (the same overlap rule
 *    the database enforces).
 *
 * Dates are plain YYYY-MM-DD strings throughout. All date maths here is done in
 * UTC on the date parts, never via new Date(local)/toISOString(), which would
 * shift the day.
 */
import { useMemo, useState } from "react";
import { useResource, useMutation } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { date, money, today } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import BookingDetail from "../components/BookingDetail.jsx";
import RoomDayReservations from "../components/RoomDayReservations.jsx";
import GuestProfile from "../components/GuestProfile.jsx";
import { BookingForm } from "./Bookings.jsx";
import {
  Badge, Button, Card, EmptyState, Field, Input, PageHeader, Select, Table,
} from "../components/ui.jsx";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Grid2X2,
  Search,
  Printer,
  FileSpreadsheet,
  RefreshCw,
} from "lucide-react";

// Layout constants for the timeline grid.
const COL_W = 46;   // px per day column
const LABEL_W = 132; // px for the room label column
const DEFAULT_DAYS = 14;

/** YYYY-MM-DD + n days, computed in UTC so the day never shifts. */
function addDays(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = Date.UTC(y, m - 1, d) + n * 86_400_000;
  const dt = new Date(t);
  const pad = (x) => String(x).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Whole days from a to b (b - a), UTC. */
function diffDays(a, b) {
  return Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000
  );
}

// Bar colour by booking status. Cancelled is never sent by the API.
const BAR_TONE = {
  Confirmed: "bg-amber-400/90 text-amber-950",
  CheckedIn: "bg-blue-500/90 text-white",
  CheckedOut: "bg-slate-400/90 text-white",
};

export default function Calendar() {
  const [tab, setTab] = useState("matrix");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reservation Calendar"
        subtitle="Monitor room inventory, daily reservations and hotel availability."
      >
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-(--border) bg-(--surface) p-1 shadow-(--shadow-card)">
          <TabButton active={tab === "matrix"} onClick={() => setTab("matrix")}>
            <Grid2X2 size={15} />
            Room Matrix
          </TabButton>

          <TabButton active={tab === "calendar"} onClick={() => setTab("calendar")}>
            <CalendarDays size={15} />
            Timeline
          </TabButton>

          <TabButton active={tab === "availability"} onClick={() => setTab("availability")}>
            <Search size={15} />
            Availability
          </TabButton>
        </div>
      </PageHeader>

      {tab === "matrix" && <RoomMatrix />}
      {tab === "calendar" && <Timeline />}
      {tab === "availability" && <Availability />}
    </div>
  );
}

function TabButton({ active, children, ...props }) {
  return (
    <button
      type="button"
      className={`
        inline-flex flex-1 items-center justify-center gap-2
        rounded-lg px-4 py-2.5 text-sm font-semibold
        transition-all duration-300 ease-out
        motion-reduce:transition-none
        sm:flex-none
        ${active
          ? "bg-brand-600 text-white shadow-sm"
          : "text-(--text-secondary) hover:bg-(--surface-muted) hover:text-(--text-primary)"
        }
      `}
      {...props}
    >
      {children}
    </button>
  );
}


/* ============================================================
   ROOM CATEGORY AVAILABILITY MATRIX
============================================================ */

function RoomMatrix() {
  const { role } = useAuth();
  const frontDesk = ["Admin", "Manager", "Receptionist"].includes(role);

  const [start, setStart] = useState(today());
  const [days, setDays] = useState(14);
  const [booking, setBooking] = useState(null);
  const [openId, setOpenId] = useState(null);
  // The matrix cell whose reservations are open: { roomType, day, booked }.
  const [dayView, setDayView] = useState(null);
  const [viewingGuest, setViewingGuest] = useState(null);
  // Bumped whenever a booking changes, so an open reservations list reloads.
  const [dayReload, setDayReload] = useState(0);
  const canSeeGuests = ["Admin", "Manager", "Receptionist", "Accountant"].includes(role);

  const end = addDays(start, days);

  const rooms = useResource("/rooms");
  const calendar = useResource(
    `/bookings/calendar?from=${start}&to=${end}`
  );

  const loading = rooms.loading || calendar.loading;

  const refresh = () => {
    rooms.reload();
    calendar.reload();
  };

  const dayList = useMemo(
    () => Array.from({ length: days }, (_, i) => addDays(start, i)),
    [start, days]
  );

  /*
   * Group physical rooms by room category.
   * Booking counts are based on room_id and the actual booking dates.
   */
  const matrix = useMemo(() => {
    const roomList = rooms.data ?? [];
    const bookingList = calendar.data ?? [];

    const groups = new Map();

    roomList.forEach((room) => {
      const type = room.room_type || "Other";

      if (!groups.has(type)) {
        groups.set(type, []);
      }

      groups.get(type).push(room);
    });

    const blockedStatuses = [
      "blocked",
      "maintenance",
      "outoforder",
      "out_of_order",
    ];

    const categories = [...groups.entries()].map(([type, categoryRooms]) => {
      const daily = dayList.map((day) => {
        const bookedRoomIds = new Set(
          bookingList
            .filter((b) =>
              b.check_in <= day &&
              b.check_out > day &&
              b.booking_status !== "Cancelled"
            )
            .map((b) => b.room_id)
        );

        const blockedRooms = categoryRooms.filter((room) =>
          blockedStatuses.includes(
            String(room.status || "").toLowerCase().replaceAll(" ", "")
          )
        );

        const blockedIds = new Set(
          blockedRooms.map((room) => room.room_id)
        );

        const booked = categoryRooms.filter((room) =>
          bookedRoomIds.has(room.room_id) && !blockedIds.has(room.room_id)
        ).length;

        const blocked = blockedRooms.length;
        const available = Math.max(
          0,
          categoryRooms.length - booked - blocked
        );

        return {
          day,
          booked,
          blocked,
          available,
          total: categoryRooms.length,
        };
      });

      return {
        type,
        total: categoryRooms.length,
        roomIds: categoryRooms.map((room) => room.room_id),
        daily,
      };
    });

    const totals = dayList.map((day, index) => ({
      day,
      booked: categories.reduce(
        (sum, category) => sum + category.daily[index].booked,
        0
      ),
      blocked: categories.reduce(
        (sum, category) => sum + category.daily[index].blocked,
        0
      ),
      available: categories.reduce(
        (sum, category) => sum + category.daily[index].available,
        0
      ),
      total: roomList.length,
    }));

    return { categories, totals };
  }, [rooms.data, calendar.data, dayList]);

  const totalRooms = (rooms.data ?? []).length;

  // The open cell's booked number as the matrix counts it NOW (it moves when a
  // booking is cancelled from inside the list), falling back to what was clicked.
  const dayBooked = dayView
    ? matrix.categories
        .find((c) => c.type === dayView.roomType)
        ?.daily.find((d) => d.day === dayView.day)?.booked ?? dayView.booked
    : 0;

  function openBooking(roomType, checkIn) {
    if (!frontDesk) return;

    setBooking({
      roomType,
      checkIn,
      checkOut: addDays(checkIn, 1),
    });
  }

  function exportExcel() {
    const escapeXml = (value) =>
      String(value ?? "").replace(/[<>&'"]/g, (char) => ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        "'": "&apos;",
        '"': "&quot;",
      })[char]);

    const rows = [];

    rows.push([
      "Room Category",
      ...dayList.flatMap((day) => [
        day,
        "Booked",
        "Blocked",
        "Available",
      ]),
    ]);

    matrix.categories.forEach((category) => {
      rows.push([
        category.type,
        ...category.daily.flatMap((item) => [
          item.day,
          item.booked,
          item.blocked,
          item.available,
        ]),
      ]);
    });

    rows.push([
      "TOTAL",
      ...matrix.totals.flatMap((item) => [
        item.day,
        item.booked,
        item.blocked,
        item.available,
      ]),
    ]);

    const xmlRows = rows.map((row) => `
      <Row>
        ${row.map((value) => {
      const numeric = typeof value === "number";
      return `
            <Cell>
              <Data ss:Type="${numeric ? "Number" : "String"}">
                ${escapeXml(value)}
              </Data>
            </Cell>
          `;
    }).join("")}
      </Row>
    `).join("");

    const xml = `<?xml version="1.0"?>
      <?mso-application progid="Excel.Sheet"?>
      <Workbook
        xmlns="urn:schemas-microsoft-com:office:spreadsheet"
        xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
        <Worksheet ss:Name="Room Availability">
          <Table>${xmlRows}</Table>
        </Worksheet>
      </Workbook>
    `;

    const blob = new Blob([xml], {
      type: "application/vnd.ms-excel;charset=utf-8",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `HMS-Room-Availability-${start}.xls`;
    link.click();

    URL.revokeObjectURL(url);
  }

  function printCalendar() {
    const printWindow = window.open("", "_blank");

    if (!printWindow) {
      window.alert("Please allow pop-ups to print the calendar.");
      return;
    }

    const headers = dayList.map((day) => `
      <th>${new Date(`${day}T00:00:00Z`).toLocaleDateString("en", {
      day: "2-digit",
      month: "short",
      timeZone: "UTC",
    })}</th>
    `).join("");

    const categoryRows = matrix.categories.map((category) => `
      <tr>
        <td><strong>${category.type}</strong><br/>${category.total} rooms</td>
        ${category.daily.map((item) => `
          <td>
            <span class="available">${item.available} available</span><br/>
            <span class="booked">${item.booked} booked</span><br/>
            <span class="blocked">${item.blocked} blocked</span>
          </td>
        `).join("")}
      </tr>
    `).join("");

    const totalRow = `
      <tr class="total">
        <td><strong>TOTAL (${totalRooms})</strong></td>
        ${matrix.totals.map((item) => `
          <td>
            <strong>${item.available} available</strong><br/>
            ${item.booked} booked<br/>
            ${item.blocked} blocked
          </td>
        `).join("")}
      </tr>
    `;

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Reservation Calendar</title>
          <style>
            body {
              font-family: Arial, sans-serif;
              padding: 20px;
              color: #222;
            }
            h2 { margin-bottom: 5px; }
            .period { color: #666; margin-bottom: 20px; }
            table {
              width: 100%;
              border-collapse: collapse;
              font-size: 10px;
            }
            th, td {
              border: 1px solid #ccc;
              padding: 7px 4px;
              text-align: center;
            }
            th {
              background: #333;
              color: white;
            }
            td:first-child {
              text-align: left;
              min-width: 110px;
            }
            .available { color: #15803d; font-weight: bold; }
            .booked { color: #b45309; }
            .blocked { color: #64748b; }
            .total { background: #eee; }
            @media print {
              body { padding: 0; }
              @page { size: landscape; margin: 10mm; }
            }
          </style>
        </head>
        <body>
          <h2>Reservation Calendar</h2>
          <p class="period">${start} to ${addDays(start, days - 1)}</p>
          <table>
            <thead>
              <tr>
                <th>Room Category</th>
                ${headers}
              </tr>
            </thead>
            <tbody>
              ${categoryRows}
              ${totalRow}
            </tbody>
          </table>
          <script>
            window.onload = () => window.print();
          </script>
        </body>
      </html>
    `);

    printWindow.document.close();
  }

  return (
    <>
      <Card
        title="Room availability matrix"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={printCalendar}>
              <Printer size={15} />
              Print / PDF
            </Button>

            <Button size="sm" variant="secondary" onClick={exportExcel}>
              <FileSpreadsheet size={15} />
              Excel
            </Button>

            <Button size="sm" variant="ghost" onClick={refresh}>
              <RefreshCw size={15} />
            </Button>
          </div>
        }
      >
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setStart(addDays(start, -days))}
            >
              <ChevronLeft size={15} />
            </Button>

            <Input
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value || today())}
              className="w-40"
            />

            <Button
              size="sm"
              variant="secondary"
              onClick={() => setStart(addDays(start, days))}
            >
              <ChevronRight size={15} />
            </Button>

            <Button
              size="sm"
              variant="ghost"
              onClick={() => setStart(today())}
            >
              Today
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-(--text-secondary)">Days</span>
            <Select
              value={String(days)}
              onChange={(e) => setDays(Number(e.target.value))}
              className="w-24"
            >
              <option value="7">7 days</option>
              <option value="14">14 days</option>
              <option value="21">21 days</option>
              <option value="30">30 days</option>
            </Select>
          </div>
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-4 text-xs">
          <Legend tone="bg-emerald-500" label="Available" />
          <Legend tone="bg-amber-400" label="Booked" />
          <Legend tone="bg-slate-400" label="Blocked" />

          <span className="text-(--text-secondary)">
            {frontDesk ? "Click an available count to create a reservation. " : ""}
            Click a booked count to see all its reservations.
          </span>
        </div>

        <ErrorBanner
          message={rooms.error || calendar.error}
          onRetry={refresh}
        />

        {loading ? (
          <Spinner label="Loading room availability..." />
        ) : totalRooms === 0 ? (
          <EmptyState message="No rooms are available in the room inventory." />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-(--border)">
            <table className="w-full min-w-max border-collapse text-sm">
              <thead>
                <tr className="bg-(--surface-muted)">
                  <th className="sticky left-0 z-20 min-w-44 border-b border-r border-(--border) bg-(--surface-muted) px-4 py-3 text-left text-xs font-bold uppercase tracking-wide">
                    Room Category
                  </th>

                  {dayList.map((day) => (
                    <th
                      key={day}
                      className={`min-w-24 border-b border-r border-(--border) px-2 py-3 text-center ${day === today() ? "bg-brand-50" : ""
                        }`}
                    >
                      <span className="block text-[10px] font-medium text-(--text-secondary)">
                        {new Date(`${day}T00:00:00Z`).toLocaleDateString("en", {
                          weekday: "short",
                          timeZone: "UTC",
                        })}
                      </span>
                      <span className="mt-1 block text-sm font-bold text-(--text-primary)">
                        {new Date(`${day}T00:00:00Z`).toLocaleDateString("en", {
                          day: "numeric",
                          month: "short",
                          timeZone: "UTC",
                        })}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {matrix.categories.map((category) => (
                  <tr key={category.type}>
                    <td className="sticky left-0 z-10 border-b border-r border-(--border) bg-(--surface) px-4 py-3">
                      <p className="font-bold text-(--text-primary)">
                        {category.type}
                      </p>
                      <p className="mt-1 text-xs text-(--text-secondary)">
                        {category.total} rooms
                      </p>
                    </td>

                    {category.daily.map((item) => (
                      <td
                        key={item.day}
                        className="border-b border-r border-(--border) p-2 text-center"
                      >
                        <div className="flex min-w-16 flex-col items-center gap-1">
                          <button
                            type="button"
                            disabled={!frontDesk || item.available === 0}
                            onClick={() => openBooking(category.type, item.day)}
                            title={
                              item.available > 0
                                ? `Book ${category.type} · ${item.day}`
                                : "No rooms available"
                            }
                            className="w-full rounded-md bg-emerald-600 px-2 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-70"
                          >
                            {item.available}
                          </button>

                          <button
                            type="button"
                            disabled={item.booked === 0}
                            onClick={() =>
                              setDayView({
                                roomType: category.type,
                                day: item.day,
                                booked: item.booked,
                              })
                            }
                            title={
                              item.booked > 0
                                ? `View ${item.booked} reservation${item.booked === 1 ? "" : "s"} · ${item.day}`
                                : "No reservations"
                            }
                            className="w-full rounded-md bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-200 disabled:cursor-default"
                          >
                            {item.booked}
                          </button>

                          <span className="w-full rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600">
                            {item.blocked}
                          </span>
                        </div>
                      </td>
                    ))}
                  </tr>
                ))}

                <tr className="bg-(--surface-muted)">
                  <td className="sticky left-0 z-10 border-r border-(--border) px-4 py-3 font-bold text-(--text-primary)">
                    TOTAL AVAILABLE
                  </td>

                  {matrix.totals.map((item) => (
                    <td
                      key={item.day}
                      className="border-r border-(--border) px-2 py-3 text-center"
                    >
                      <span className="text-lg font-bold tabular-nums text-emerald-700">
                        {item.available}
                      </span>
                      <span className="mt-1 block text-[10px] text-(--text-secondary)">
                        {item.booked} booked · {item.blocked} blocked
                      </span>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {booking && (
        <BookingForm
          initialCheckIn={booking.checkIn}
          initialCheckOut={booking.checkOut}
          initialRoomType={booking.roomType}
          onClose={() => setBooking(null)}
          onSaved={(id) => {
            setBooking(null);
            refresh();
            setOpenId(id);
          }}
        />
      )}

      {dayView && (
        <RoomDayReservations
          key={dayReload}
          day={dayView.day}
          roomType={dayView.roomType}
          expectedCount={dayBooked}
          canSeeGuests={canSeeGuests}
          onClose={() => setDayView(null)}
          onOpenBooking={setOpenId}
          onOpenGuest={setViewingGuest}
        />
      )}

      {viewingGuest && (
        <GuestProfile guest={viewingGuest} onClose={() => setViewingGuest(null)} />
      )}

      {openId && (
        <BookingDetail
          bookingId={openId}
          onClose={() => setOpenId(null)}
          onChanged={() => {
            refresh();
            setDayReload((n) => n + 1);
          }}
        />
      )}
    </>
  );
}


/* ============================================================ timeline */
function Timeline() {
  const { role } = useAuth();
  const frontDesk = ["Admin", "Manager", "Receptionist"].includes(role);

  const [start, setStart] = useState(today());
  const days = DEFAULT_DAYS;
  const end = addDays(start, days); // exclusive - the API's `to`

  const rooms = useResource("/rooms");
  const calendar = useResource(`/bookings/calendar?from=${start}&to=${end}`);

  const [openId, setOpenId] = useState(null);
  const [newBooking, setNewBooking] = useState(false);

  const dayList = useMemo(
    () => Array.from({ length: days }, (_, i) => addDays(start, i)),
    [start, days]
  );

  // Group bookings by room so each lane renders its own bars - one pass, no
  // per-room query.
  const byRoom = useMemo(() => {
    const map = new Map();
    for (const b of calendar.data ?? []) {
      if (!map.has(b.room_id)) map.set(b.room_id, []);
      map.get(b.room_id).push(b);
    }
    return map;
  }, [calendar.data]);

  const gridWidth = LABEL_W + days * COL_W;
  const loading = rooms.loading || calendar.loading;

  return (
    <>
      <Card
        title="Room timeline"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setStart(addDays(start, -days))}
            >
              <ChevronLeft size={15} />
              Earlier
            </Button>

            <Input
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value || today())}
              className="w-40"
            />

            <Button
              size="sm"
              variant="secondary"
              onClick={() => setStart(addDays(start, days))}
            >
              Later
              <ChevronRight size={15} />
            </Button>

            <Button
              size="sm"
              variant="ghost"
              onClick={() => setStart(today())}
            >
              Today
            </Button>
          </div>
        }
      >
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <CalendarDays size={17} className="text-brand-600" />

              <p className="text-sm font-bold text-(--text-primary)">
                {date(start)}
                <span className="px-2 text-(--text-muted)">—</span>
                {date(addDays(start, days - 1))}
              </p>
            </div>

            <p className="mt-1.5 pl-6 text-xs text-(--text-secondary)">
              {days}-day reservation overview
            </p>
          </div>

          {frontDesk && (
            <span
              className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold"
              style={{
                borderColor: "color-mix(in srgb, var(--hotel-accent) 30%, var(--border))",
                backgroundColor: "color-mix(in srgb, var(--hotel-accent) 10%, var(--surface))",
                color: "var(--hotel-primary)",
              }}
            >
              <span className="h-2 w-2 rounded-full bg-brand-500" />
              Select an empty date cell to start a booking
            </span>
          )}
        </div>

        <ErrorBanner
          message={rooms.error || calendar.error}
          onRetry={() => { rooms.reload(); calendar.reload(); }}
        />

        {loading ? (
          <Spinner label="Loading the calendar..." />
        ) : (rooms.data ?? []).length === 0 ? (
          <EmptyState message="No rooms to show." />
        ) : (
          <div className="overflow-hidden rounded-2xl border border-(--border) bg-(--surface) shadow-(--shadow-card)">
            <div className="overflow-x-auto">
              <div style={{ minWidth: gridWidth }}>
                {/* header: date columns */}
                <div className="flex border-b border-(--border) bg-(--surface-muted)">
                  <div
                    style={{ width: LABEL_W }}
                    className="shrink-0 px-3 py-3 text-xs font-bold uppercase tracking-wider text-(--text-secondary)"
                  >
                    Room
                  </div>
                  {dayList.map((d) => {
                    const [, , dd] = d.split("-");
                    const isToday = d === today();
                    return (
                      <div
                        key={d}
                        style={{ width: COL_W }}
                        className={`
                          transition-colors duration-200
                          shrink-0 border-l border-(--border) py-2 text-center
                           ${isToday
                            ? "bg-brand-50 text-brand-700"
                            : "text-(--text-secondary)"
                          }
`}
                      >
                        <span className="block text-[10px] font-medium uppercase">
                          {new Date(`${d}T00:00:00Z`).toLocaleDateString("en", { weekday: "short", timeZone: "UTC" })}
                        </span>
                        <span className={`mt-0.5 block text-sm ${isToday ? "font-bold" : "font-semibold"}`}>
                          {Number(dd)}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* one lane per room */}
                {(rooms.data ?? []).map((room) => {
                  const bars = byRoom.get(room.room_id) ?? [];
                  return (
                    <div
                      key={room.room_id}
                      className="flex items-stretch border-b border-(--border) last:border-b-0 transition-colors duration-200 hover:bg-(--surface-muted)/50"
                    >
                      <div
                        style={{ width: LABEL_W }}
                        className="flex shrink-0 flex-col justify-center border-r border-(--border) bg-(--surface) px-3 py-2"
                      >
                        <span className="text-sm font-bold text-(--text-primary)">
                          {room.room_number}
                        </span>
                        <span className="mt-0.5 text-xs text-(--text-secondary)">
                          {room.room_type}
                        </span>
                      </div>

                      <div
                        className="relative"
                        style={{ width: days * COL_W, minHeight: 52 }}
                      >
                        {/* day cells (also the click targets for a new booking) */}
                        {dayList.map((d, i) => (
                          <div
                            key={d}
                            style={{ left: i * COL_W, width: COL_W }}
                            className={`
                              transition-colors duration-200
                              ${d === today() ? "bg-brand-50/40" : ""}
                              absolute inset-y-0 border-l border-(--border)
                              ${frontDesk
                                ? "cursor-pointer hover:bg-brand-100/60"
                                : ""
                              }
`}
                            title={frontDesk ? `New booking · Room ${room.room_number} · ${d}` : undefined}
                            onClick={frontDesk ? () => setNewBooking(true) : undefined}
                          />
                        ))}

                        {/* booking bars, clipped to the window */}
                        {bars.map((b) => {
                          const s = Math.max(0, diffDays(start, b.check_in));
                          const e = Math.min(days, diffDays(start, b.check_out));
                          const width = e - s;
                          if (width <= 0) return null; // outside the visible window
                          return (
                            <button
                              key={b.booking_id}
                              type="button"
                              onClick={(ev) => { ev.stopPropagation(); setOpenId(b.booking_id); }}
                              title={`${b.guest_name} · ${b.booking_status} · ${date(b.check_in)} → ${date(b.check_out)}`}
                              style={{
                                left: s * COL_W + 2,
                                width: width * COL_W - 4,
                                top: 8,
                                bottom: 8,
                              }}
                              className={`
                                rounded-lg px-2 text-xs font-semibold shadow-sm
                                ring-1 ring-black/5
                                transition-[filter,transform,box-shadow] duration-200
                                hover:z-20 hover:brightness-105 hover:shadow-md
                                absolute z-10 flex items-center overflow-hidden
                                ${BAR_TONE[b.booking_status] ?? "bg-slate-300"}
`}
                            >
                              <span className="truncate">{b.guest_name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-(--border) pt-4 text-xs">
          <Legend tone="bg-amber-400" label="Confirmed" />
          <Legend tone="bg-blue-500" label="Checked in" />
          <Legend tone="bg-slate-400" label="Checked out" />
          <span className="text-(--text-muted)">
            Checkout day is a turnover day — bars end where the next stay can begin.
          </span>
        </div>
      </Card>

      {openId && (
        <BookingDetail
          bookingId={openId}
          onClose={() => setOpenId(null)}
          onChanged={() => { calendar.reload(); rooms.reload(); }}
        />
      )}
      {newBooking && (
        <BookingForm
          onClose={() => setNewBooking(false)}
          onSaved={() => { setNewBooking(false); calendar.reload(); rooms.reload(); }}
        />
      )}
    </>
  );
}

function Legend({ tone, label }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className={`inline-block h-2.5 w-2.5 rounded-full ${tone}`} />
      <span className="font-medium text-(--text-secondary)">
        {label}
      </span>
    </span>
  );
}

/* ============================================================ availability */

function Availability() {
  const { run, busy, error } = useMutation();
  const [form, setForm] = useState({
    check_in: today(),
    check_out: today(1),
    guests: 1,
    room_type: "",
  });
  const [results, setResults] = useState(null);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const valid = form.check_in && form.check_out && form.check_out > form.check_in;

  async function search(event) {
    event?.preventDefault();
    const params = new URLSearchParams({
      check_in: form.check_in,
      check_out: form.check_out,
      capacity: String(Number(form.guests) || 1),
    });
    if (form.room_type) params.set("room_type", form.room_type);
    const result = await run((api) => api.get(`/rooms/available?${params}`));
    if (result.ok) setResults(result.data ?? []);
  }

  return (
    <Card title="Find an available room">
      <div className="mb-5">
        <p className="text-sm leading-relaxed text-(--text-secondary)">
          Choose your stay dates, guest count and preferred room type
          to find rooms available for your reservation.
        </p>
      </div>

      <form onSubmit={search} className="space-y-5">
        <ErrorBanner message={error} />

        <div className="
                        grid gap-4 rounded-2xl
                        bg-(--surface-muted)
                        p-4 sm:grid-cols-2 lg:grid-cols-4
                        border border-(--border)
">
          <Field label="Check-in" required>
            <Input type="date" value={form.check_in} onChange={set("check_in")} required />
          </Field>
          <Field
            label="Check-out"
            required
            error={form.check_out && !valid ? "Check-out must be after check-in." : undefined}
          >
            <Input type="date" value={form.check_out} onChange={set("check_out")} required />
          </Field>
          <Field label="Guests" required>
            <Input type="number" min="1" max="20" value={form.guests} onChange={set("guests")} />
          </Field>
          <Field label="Room type">
            <Select value={form.room_type} onChange={set("room_type")}>
              <option value="">Any type</option>
              <option>Standard</option>
              <option>Deluxe</option>
              <option>Suite</option>
            </Select>
          </Field>
        </div>

        <div className="flex justify-end">
          <Button onClick={search} disabled={busy || !valid}>
            <Search size={16} />
            {busy ? "Searching..." : "Search availability"}
          </Button>
        </div>
      </form>

      {results !== null && (
        <div className="mt-6 border-t border-(--border) pt-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Grid2X2 size={17} className="text-brand-600" />

                <h3 className="text-base font-bold text-(--text-primary)">
                  Available rooms
                </h3>
              </div>

              <p className="mt-1.5 text-xs text-(--text-secondary)">
                {date(form.check_in)} → {date(form.check_out)}
              </p>
            </div>

            <span
              className="rounded-xl border px-3 py-2 text-xs font-bold"
              style={{
                borderColor: "color-mix(in srgb, var(--hotel-primary) 25%, var(--border))",
                backgroundColor: "color-mix(in srgb, var(--hotel-primary) 10%, var(--surface))",
                color: "var(--hotel-primary)",
              }}
            >
              {results.length} available
            </span>
          </div>

          <Table
            columns={[
              {
                key: "room_number", header: "Room", nowrap: true,
                render: (r) => (
                  <span className="font-semibold text-(--text-primary)">
                    {r.room_number}
                  </span>
                )
              },
              { key: "room_type", header: "Type" },
              { key: "floor", header: "Floor", align: "right" },
              { key: "capacity", header: "Sleeps", align: "right" },
              {
                key: "price_per_night", header: "Per night", align: "right",
                render: (r) => (
                  <span className="font-semibold text-(--text-primary)">
                    {money(r.price_per_night)}
                  </span>
                )
              },
              { key: "status", header: "Now", render: (r) => <Badge status={r.status} /> },
            ]}
            rows={results}
            keyOf={(r) => r.room_id}
            empty="No rooms are free for those dates. Try a different range or room type."
          />

          {results.length > 0 && (
            <p className="mt-3 text-xs text-(--text-secondary)">
              {results.length} room{results.length === 1 ? "" : "s"} free for{" "}
              {date(form.check_in)} → {date(form.check_out)}.
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
