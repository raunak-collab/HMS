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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, errorMessage } from "../lib/api.js";
import { useResource } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { date, money, today } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import BookingDetail from "../components/BookingDetail.jsx";
import RoomDayReservations from "../components/RoomDayReservations.jsx";
import GuestProfile from "../components/GuestProfile.jsx";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Table,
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
  DownloadIcon,
  Info,
} from "lucide-react";
import { useNavigate } from "react-router-dom";

// Layout constants for the timeline grid.
const COL_W = 46; // px per day column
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
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000,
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
        actionsClassName="
    flex w-full min-w-0
    items-center justify-start
    sm:w-auto sm:shrink-0 sm:justify-end
  "
      >
        <div
          className="
      grid w-full grid-cols-3 gap-1
      rounded-xl
      border border-(--border)
      bg-(--surface-muted)
      p-1 shadow-sm
      sm:inline-flex sm:w-auto sm:flex-nowrap
    "
        >
          <TabButton active={tab === "matrix"} onClick={() => setTab("matrix")}>
            <Grid2X2 size={16} />
            <span>Room Matrix</span>
          </TabButton>

          <TabButton
            active={tab === "calendar"}
            onClick={() => setTab("calendar")}
          >
            <CalendarDays size={16} />
            <span>Timeline</span>
          </TabButton>

          <TabButton
            active={tab === "availability"}
            onClick={() => setTab("availability")}
          >
            <Search size={16} />
            <span>Availability</span>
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
      {...props}
      type="button"
      aria-pressed={active}
      className={`
        relative inline-flex min-w-0 flex-1 sm:flex-none
        items-center justify-center gap-2
        whitespace-nowrap rounded-lg
        px-3 py-2.5 sm:px-4
        text-xs sm:text-sm font-semibold
        select-none appearance-none outline-none
        border border-transparent
        transition-[background,color,border-color,box-shadow,transform]
        duration-200 ease-out
        motion-reduce:transition-none
        focus-visible:ring-2 focus-visible:ring-(--hotel-accent)
        focus-visible:ring-offset-2
        focus-visible:ring-offset-(--surface)
        active:scale-[0.98]
        ${active
          ? "text-white shadow-md"
          : "bg-transparent text-(--text-secondary) hover:bg-(--surface) hover:text-(--hotel-primary) hover:border-(--border)"
        }
      `}
      style={
        active
          ? {
            background:
              "linear-gradient(135deg, var(--hotel-primary), var(--hotel-accent))",
            color: "#fff",
            WebkitTextFillColor: "#fff",
            boxShadow:
              "0 3px 10px color-mix(in srgb, var(--hotel-primary) 22%, transparent)",
          }
          : {
            color: "var(--text-secondary)",
            WebkitTextFillColor: "var(--text-secondary)",
          }
      }
    >
      {children}
    </button>
  );
}

function AvailabilityCell({ value, type, disabled, onClick, title }) {
  const styles = {
    available: {
      background: "color-mix(in srgb, #16a34a 12%, var(--surface))",
      color: "var(--text-primary)",
      borderColor: "color-mix(in srgb, #16a34a 25%, var(--border))",
    },
    booked: {
      background: "color-mix(in srgb, #d97706 12%, var(--surface))",
      color: "var(--text-primary)",
      borderColor: "color-mix(in srgb, #d97706 25%, var(--border))",
    },
    blocked: {
      background: "color-mix(in srgb, var(--text-muted) 10%, var(--surface))",
      color: "var(--text-secondary)",
      borderColor: "var(--border)",
    },
  };

  const style = styles[type];

  if (type === "blocked") {
    return (
      <div
        title={title}
        className="w-full rounded-lg border px-2 py-2 text-sm font-bold tabular-nums"
        style={style}
      >
        {value}
      </div>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={title}
      className="
        w-full rounded-lg border px-2 py-2
        text-[15px] font-bold tabular-nums
        transition-all duration-200
        hover:-translate-y-0.5 hover:shadow-sm
        disabled:cursor-not-allowed disabled:opacity-50
        focus-visible:outline-none focus-visible:ring-2
        focus-visible:ring-(--hotel-accent)
      "
      style={style}
    >
      {value}
    </button>
  );
}

/* ============================================================
   ROOM CATEGORY AVAILABILITY MATRIX
============================================================ */

function RoomMatrix() {
  const { role } = useAuth();
  const navigate = useNavigate();
  const frontDesk = ["Admin", "Manager", "Receptionist"].includes(role);

  const [start, setStart] = useState(today());
  const [days, setDays] = useState(14);
  const [openId, setOpenId] = useState(null);
  // The matrix cell whose reservations are open: { roomType, day, booked }.
  const [dayView, setDayView] = useState(null);
  const [viewingGuest, setViewingGuest] = useState(null);
  // Bumped whenever a booking changes, so an open reservations list reloads.
  const [dayReload, setDayReload] = useState(0);
  const canSeeGuests = [
    "Admin",
    "Manager",
    "Receptionist",
    "Accountant",
  ].includes(role);

  const end = addDays(start, days);

  const rooms = useResource("/rooms");
  const calendar = useResource(`/bookings/calendar?from=${start}&to=${end}`);

  const loading = rooms.loading || calendar.loading;

  const refresh = () => {
    rooms.reload();
    calendar.reload();
  };

  const dayList = useMemo(
    () => Array.from({ length: days }, (_, i) => addDays(start, i)),
    [start, days],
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
            .filter(
              (b) =>
                b.check_in <= day &&
                b.check_out > day &&
                b.booking_status !== "Cancelled",
            )
            .map((b) => b.room_id),
        );

        const blockedRooms = categoryRooms.filter((room) =>
          blockedStatuses.includes(
            String(room.status || "")
              .toLowerCase()
              .replaceAll(" ", ""),
          ),
        );

        const blockedIds = new Set(blockedRooms.map((room) => room.room_id));

        const booked = categoryRooms.filter(
          (room) =>
            bookedRoomIds.has(room.room_id) && !blockedIds.has(room.room_id),
        ).length;

        const blocked = blockedRooms.length;
        const available = Math.max(0, categoryRooms.length - booked - blocked);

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
        0,
      ),
      blocked: categories.reduce(
        (sum, category) => sum + category.daily[index].blocked,
        0,
      ),
      available: categories.reduce(
        (sum, category) => sum + category.daily[index].available,
        0,
      ),
      total: roomList.length,
    }));

    return { categories, totals };
  }, [rooms.data, calendar.data, dayList]);

  const totalRooms = (rooms.data ?? []).length;

  // The open cell's booked number as the matrix counts it NOW (it moves when a
  // booking is cancelled from inside the list), falling back to what was clicked.
  const dayBooked = dayView
    ? (matrix.categories
      .find((c) => c.type === dayView.roomType)
      ?.daily.find((d) => d.day === dayView.day)?.booked ?? dayView.booked)
    : 0;

  function openBooking(roomType, checkIn) {
    if (!frontDesk) return;

    const params = new URLSearchParams({
      room_type: roomType,
      check_in: checkIn,
      check_out: addDays(checkIn, 1),
    });

    navigate(`/front-office/reservation-guest?${params.toString()}`);
  }

  function exportExcel() {
    const escapeXml = (value) =>
      String(value ?? "").replace(
        /[<>&'"]/g,
        (char) =>
          ({
            "<": "&lt;",
            ">": "&gt;",
            "&": "&amp;",
            "'": "&apos;",
            '"': "&quot;",
          })[char],
      );

    const rows = [];

    rows.push([
      "Room Category",
      ...dayList.flatMap((day) => [day, "Booked", "Blocked", "Available"]),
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

    const xmlRows = rows
      .map(
        (row) => `
      <Row>
        ${row
            .map((value) => {
              const numeric = typeof value === "number";
              return `
            <Cell>
              <Data ss:Type="${numeric ? "Number" : "String"}">
                ${escapeXml(value)}
              </Data>
            </Cell>
          `;
            })
            .join("")}
      </Row>
    `,
      )
      .join("");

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

    const headers = dayList
      .map(
        (day) => `
      <th>${new Date(`${day}T00:00:00Z`).toLocaleDateString("en", {
          day: "2-digit",
          month: "short",
          timeZone: "UTC",
        })}</th>
    `,
      )
      .join("");

    const categoryRows = matrix.categories
      .map(
        (category) => `
      <tr>
        <td><strong>${category.type}</strong><br/>${category.total} rooms</td>
        ${category.daily
            .map(
              (item) => `
          <td>
            <span class="available">${item.available} available</span><br/>
            <span class="booked">${item.booked} booked</span><br/>
            <span class="blocked">${item.blocked} blocked</span>
          </td>
        `,
            )
            .join("")}
      </tr>
    `,
      )
      .join("");

    const totalRow = `
      <tr class="total">
        <td><strong>TOTAL (${totalRooms})</strong></td>
        ${matrix.totals
        .map(
          (item) => `
          <td>
            <strong>${item.available} available</strong><br/>
            ${item.booked} booked<br/>
            ${item.blocked} blocked
          </td>
        `,
        )
        .join("")}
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
          <div className="flex items-center gap-2">
            {/* Custom export dropdown */}
            <div className="relative w-49">
              <DownloadIcon
                size={19}
                weight="duotone"
                className="
            pointer-events-none absolute left-3 top-1/2 z-10
            -translate-y-1/2 text-(--hotel-primary)
          "
              />

              <Select
                value=""
                placeholder="Export options"
                aria-label="Export room availability"
                className="
            h-10 min-h-10 w-full
            pl-10 pr-3
            text-xs font-semibold
            shadow-sm
            hover:border-(--border-accent)
          "
                onChange={(e) => {
                  const action = e.target.value;

                  if (action === "pdf") {
                    printCalendar();
                  }

                  if (action === "excel") {
                    exportExcel();
                  }
                }}
              >
                <option value="pdf">
                  <span className="flex items-center gap-2.5">
                    <Printer
                      size={17}
                      className="shrink-0 text-(--hotel-primary)"
                    />
                    <span>Print / PDF</span>
                  </span>
                </option>

                <option value="excel">
                  <span className="flex items-center gap-2.5">
                    <FileSpreadsheet
                      size={17}
                      className="shrink-0 text-emerald-600"
                    />
                    <span>Excel Spreadsheet</span>
                  </span>
                </option>
              </Select>
            </div>

            {/* Refresh */}
            <Button
              size="sm"
              variant="secondary"
              onClick={refresh}
              title="Refresh room availability"
              aria-label="Refresh room availability"
            >
              <RefreshCw size={16} />
            </Button>
          </div>
        }
      >
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          {/* Date Navigation */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setStart(addDays(start, -days))}
                title="Previous period"
                className="h-10 w-10 justify-center"
              >
                <ChevronLeft size={17} />
              </Button>

              <Input
                type="date"
                value={start}
                onChange={(e) => setStart(e.target.value || today())}
                className="h-10 w-52! text-center"
              />

              <Button
                size="sm"
                variant="secondary"
                onClick={() => setStart(addDays(start, days))}
                title="Next period"
                className="h-10 w-10 justify-center"
              >
                <ChevronRight size={17} />
              </Button>
            </div>

            <Button
              size="sm"
              variant="ghost"
              onClick={() => setStart(today())}
              className="h-10"
            >
              Today
            </Button>
          </div>

          {/* Period Selector */}
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-(--text-secondary)">
              Period
            </span>

            <Select
              value={String(days)}
              onChange={(e) => setDays(Number(e.target.value))}
              className="w-32!"
            >
              <option value="7">7 days</option>
              <option value="14">14 days</option>
              <option value="21">21 days</option>
              <option value="30">30 days</option>
            </Select>
          </div>
        </div>

        {/* Summary */}
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            {
              label: "Total rooms",
              value: totalRooms,
              color: "var(--hotel-primary)",
            },
            {
              label: "Available today",
              value: matrix.totals[0]?.available ?? 0,
              color: "#16a34a",
            },
            {
              label: "Booked today",
              value: matrix.totals[0]?.booked ?? 0,
              color: "#d97706",
            },
            {
              label: "Blocked today",
              value: matrix.totals[0]?.blocked ?? 0,
              color: "var(--text-muted)",
            },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-xl border p-3 sm:p-4"
              style={{
                background: "var(--surface-raised)",
                borderColor: "var(--border)",
                boxShadow: "var(--shadow-card)",
              }}
            >
              <p className="text-[13px] font-medium text-(--text-secondary)">
                {item.label}
              </p>
              <p
                className="mt-2 text-2xl font-bold tabular-nums"
                style={{ color: item.color }}
              >
                {item.value}
              </p>
            </div>
          ))}
        </div>

        {/* Legend */}

        <div
          className="
    mb-4 flex flex-col gap-3
    rounded-xl border p-3 sm:p-4
    lg:flex-row lg:items-center lg:justify-between
  "
          style={{
            background: "var(--surface-muted)",
            borderColor: "var(--border)",
          }}
        >
          {/* Status legend */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
            {[
              { label: "Available", color: "#16a34a" },
              { label: "Booked", color: "#d97706" },
              { label: "Blocked", color: "#64748b" },
            ].map((item) => (
              <span
                key={item.label}
                className="inline-flex items-center gap-2"
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-offset-2 ring-offset-(--surface-muted)"
                  style={{
                    background: item.color,
                    "--tw-ring-color": `color-mix(in srgb, ${item.color} 25%, transparent)`,
                  }}
                />

                <span className="text-[13px] font-semibold text-(--text-secondary)">
                  {item.label}
                </span>
              </span>
            ))}
          </div>

          {/* Instruction */}
          <div
            className="
      flex items-start gap-2
      border-t border-(--border) pt-3
      lg:max-w-[48%] lg:justify-end
      lg:border-t-0 lg:pt-0
    "
          >
            <Info
              size={16}
              className="mt-0.5 shrink-0 text-(--text-muted)"
            />

            <p className="text-[13px] leading-relaxed text-(--text-muted) lg:text-right">
              {frontDesk
                ? "Select available rooms to create a reservation."
                : "Select booked rooms to view reservations."}
            </p>
          </div>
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
          <div
            className="overflow-x-auto rounded-2xl border"
            style={{
              borderColor: "var(--border)",
              background: "var(--surface)",
            }}
          >
            <table className="w-full min-w-max border-collapse text-sm">
              <thead>
                <tr>
                  <th
                    className="
                sticky left-0 z-30 min-w-44
                border-b border-r px-4 py-4
                text-left text-xs font-bold
                uppercase tracking-wider
              "
                    style={{
                      background: "var(--surface-muted)",
                      borderColor: "var(--border)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    Room category
                  </th>

                  {dayList.map((day) => {
                    const isToday = day === today();

                    return (
                      <th
                        key={day}
                        className="min-w-24 border-b border-r px-3 py-3 text-center"
                        style={{
                          background: isToday
                            ? "color-mix(in srgb, var(--hotel-primary) 12%, var(--surface-muted))"
                            : "var(--surface-muted)",
                          borderColor: "var(--border)",
                        }}
                      >
                        <span className="block text-[13px] font-medium text-(--text-secondary)">
                          {new Date(`${day}T00:00:00Z`).toLocaleDateString(
                            "en",
                            {
                              weekday: "short",
                              timeZone: "UTC",
                            },
                          )}
                        </span>

                        <span
                          className="mt-1 block text-sm font-bold"
                          style={{
                            color: isToday
                              ? "var(--hotel-primary)"
                              : "var(--text-primary)",
                          }}
                        >
                          {new Date(`${day}T00:00:00Z`).toLocaleDateString(
                            "en",
                            {
                              day: "numeric",
                              month: "short",
                              timeZone: "UTC",
                            },
                          )}
                        </span>

                        {isToday && (
                          <span
                            className="mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold"
                            style={{
                              background: "var(--hotel-primary)",
                              color: "#fff",
                            }}
                          >
                            TODAY
                          </span>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody>
                {matrix.categories.map((category) => (
                  <tr key={category.type}>
                    <td
                      className="sticky left-0 z-20 border-b border-r px-4 py-4"
                      style={{
                        background: "var(--surface)",
                        borderColor: "var(--border)",
                      }}
                    >
                      <p className="font-bold text-sm sm:text-[15px] text-(--text-primary)">
                        {category.type}
                      </p>
                      <p className="mt-1 text-[13px] text-(--text-secondary)">
                        {category.total} rooms
                      </p>
                    </td>

                    {category.daily.map((item) => (
                      <td
                        key={item.day}
                        className="border-b border-r p-2 text-center"
                        style={{ borderColor: "var(--border)" }}
                      >
                        <div className="flex min-w-16 flex-col gap-1.5">
                          <AvailabilityCell
                            type="available"
                            value={item.available}
                            disabled={!frontDesk || item.available === 0}
                            onClick={() => openBooking(category.type, item.day)}
                            title={
                              item.available > 0
                                ? `Book ${category.type} · ${item.day}`
                                : "No rooms available"
                            }
                          />

                          <AvailabilityCell
                            type="booked"
                            value={item.booked}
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
                                ? `View ${item.booked} reservation(s) · ${item.day}`
                                : "No reservations"
                            }
                          />

                          <AvailabilityCell
                            type="blocked"
                            value={item.blocked}
                            title={`${item.blocked} blocked rooms`}
                          />
                        </div>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>

              <tfoot>
                <tr
                  style={{
                    background: "var(--surface-muted)",
                  }}
                >
                  <td
                    className="sticky left-0 z-20 border-r px-4 py-4"
                    style={{
                      background: "var(--surface-muted)",
                      borderColor: "var(--border)",
                    }}
                  >
                    <p className="font-bold text-(--text-primary)">TOTAL</p>
                    <p className="mt-1 text-xs text-(--text-secondary)">
                      {totalRooms} rooms
                    </p>
                  </td>

                  {matrix.totals.map((item) => (
                    <td
                      key={item.day}
                      className="border-r px-2 py-3 text-center"
                      style={{ borderColor: "var(--border)" }}
                    >
                      <span
                        className="text-lg font-bold tabular-nums"
                        style={{ color: "#16a34a" }}
                      >
                        {item.available}
                      </span>

                      <span className="mt-1 block text-[11px] text-(--text-secondary)">
                        {item.booked} booked · {item.blocked} blocked
                      </span>
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>

      {dayView && (
        <RoomDayReservations
          key={dayReload}
          day={dayView.day}
          roomType={dayView.roomType}
          expectedCount={dayBooked}
          canSeeGuests={canSeeGuests}
          onClose={() => setDayView(null)}
          onOpenBooking={(bookingId) => {
            setViewingGuest(null);
            setOpenId(bookingId);
          }}
          onOpenGuest={(guest) => {
            setOpenId(null);
            setViewingGuest(guest);
          }}
        />
      )}

      {viewingGuest && (
        <GuestProfile
          guest={viewingGuest}
          onClose={() => setViewingGuest(null)}
        />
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

/* ============================================================
   PAGINATED ROOM RESOURCE FOR TIMELINE
============================================================ */

const TIMELINE_PAGE_SIZE = 20;

function usePagedRooms(search, page) {
  const [data, setData] = useState(null);

  const [meta, setMeta] = useState({
    page: 1,
    limit: TIMELINE_PAGE_SIZE,
    total: 0,
    pages: 0,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const requestId = useRef(0);
  const pageCache = useRef(new Map());
  const inFlight = useRef(new Map());

  const normalizedSearch = search.trim();

  // Debounce server-side search.
  useEffect(() => {
    const timer = setTimeout(
      () => {
        setDebouncedSearch(normalizedSearch);
      },
      normalizedSearch ? 350 : 0,
    );

    return () => clearTimeout(timer);
  }, [normalizedSearch]);

  const makeParams = useCallback(
    (targetPage) => {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: String(TIMELINE_PAGE_SIZE),
      });

      if (debouncedSearch) {
        params.set("search", debouncedSearch);
      }

      return params;
    },
    [debouncedSearch],
  );

  // Fetch once per cache key. Concurrent consumers reuse the same promise.
  const fetchPage = useCallback(
    async (targetPage, currentRefreshKey) => {
      const cacheKey = `${currentRefreshKey}::${debouncedSearch}::${targetPage}`;

      const cached = pageCache.current.get(cacheKey);

      if (cached) {
        return cached;
      }

      const existingRequest = inFlight.current.get(cacheKey);

      if (existingRequest) {
        return existingRequest;
      }

      const request = api
        .get(`/rooms?${makeParams(targetPage)}`)
        .then((response) => {
          const result = {
            data: response.data?.data ?? [],
            meta: response.data?.meta ?? {
              page: targetPage,
              limit: TIMELINE_PAGE_SIZE,
              total: 0,
              pages: 0,
            },
          };

          pageCache.current.set(cacheKey, result);

          return result;
        })
        .finally(() => {
          inFlight.current.delete(cacheKey);
        });

      inFlight.current.set(cacheKey, request);

      return request;
    },
    [debouncedSearch, makeParams],
  );

  // Load the selected page.
  useEffect(() => {
    let cancelled = false;
    const currentRequest = ++requestId.current;
    const currentRefreshKey = refreshKey;
    const cacheKey = `${currentRefreshKey}::${debouncedSearch}::${page}`;

    setError("");

    const cached = pageCache.current.get(cacheKey);

    if (cached) {
      setData(cached.data);
      setMeta(cached.meta);
      setLoading(false);

      return () => {
        cancelled = true;
      };
    }

    setData(null);
    setLoading(true);

    fetchPage(page, currentRefreshKey)
      .then((result) => {
        if (cancelled || currentRequest !== requestId.current) {
          return;
        }

        setData(result.data);
        setMeta(result.meta);
      })
      .catch((err) => {
        if (!cancelled && currentRequest === requestId.current) {
          setError(errorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled && currentRequest === requestId.current) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [page, debouncedSearch, refreshKey, fetchPage]);

  // Silently prefetch the next page.
  useEffect(() => {
    if (loading || !data || meta.page >= meta.pages) {
      return;
    }

    const nextPage = page + 1;
    const cacheKey = `${refreshKey}::${debouncedSearch}::${nextPage}`;

    if (pageCache.current.has(cacheKey) || inFlight.current.has(cacheKey)) {
      return;
    }

    fetchPage(nextPage, refreshKey).catch(() => {
      // Prefetch errors should not interrupt the visible timeline.
    });
  }, [
    data,
    loading,
    meta.page,
    meta.pages,
    page,
    refreshKey,
    debouncedSearch,
    fetchPage,
  ]);

  const reload = useCallback(() => {
    // A new refresh key makes all old cached pages irrelevant.
    setRefreshKey((value) => value + 1);
  }, []);

  return {
    data: data ?? [],
    meta,
    loading,
    error,
    reload,
    hasPrevious: page > 1,
    hasNext: page < meta.pages,
    isUpdating: loading && data === null,
  };
}

/* ============================================================ timeline */
function Timeline() {
  const { role } = useAuth();
  const frontDesk = ["Admin", "Manager", "Receptionist"].includes(role);

  const [start, setStart] = useState(today());
  const days = DEFAULT_DAYS;
  const end = addDays(start, days); // exclusive - the API's `to`

  const [roomSearch, setRoomSearch] = useState("");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState(null);

  // Only room data is paginated.
  const rooms = usePagedRooms(roomSearch, page);

  // Booking calendar remains independent of room pagination.
  const calendar = useResource(`/bookings/calendar?from=${start}&to=${end}`);

  const dayList = useMemo(
    () => Array.from({ length: days }, (_, i) => addDays(start, i)),
    [start, days],
  );

  // Group bookings by room so each visible lane renders its own bars.
  const byRoom = useMemo(() => {
    const map = new Map();

    for (const booking of calendar.data ?? []) {
      if (!map.has(booking.room_id)) {
        map.set(booking.room_id, []);
      }

      map.get(booking.room_id).push(booking);
    }

    return map;
  }, [calendar.data]);

  const gridWidth = LABEL_W + days * COL_W;
  const loading = rooms.loading || calendar.loading;

  const totalRooms = rooms.meta.total;
  const totalPages = rooms.meta.pages;

  function refresh() {
    rooms.reload();
    calendar.reload();
  }

  function changeSearch(value) {
    setRoomSearch(value);
    setPage(1);
  }

  function previousPeriod() {
    setStart(addDays(start, -days));
  }

  function nextPeriod() {
    setStart(addDays(start, days));
  }

  return (
    <>
      <Card
        title="Room timeline"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                onClick={previousPeriod}
                title="Previous period"
                className="h-10 sm:w-24 justify-center"
              >
                <ChevronLeft size={18} />
                <span className="hidden sm:block">Earlier</span>
              </Button>

              <Input
                type="date"
                value={start}
                onChange={(e) => setStart(e.target.value || today())}
                className="h-10 sm:w-60! text-center"
              />

              <Button
                size="sm"
                variant="secondary"
                onClick={nextPeriod}
                title="Next period"
                className="h-10 sm:w-24 justify-center"
              >
                <span className="hidden sm:block">Later</span>
                <ChevronRight size={18} />
              </Button>
            </div>

            <Button
              size="sm"
              variant="ghost"
              onClick={() => setStart(today())}
              className="h-10"
            >
              Today
            </Button>
          </div>
        }
      >
        {/* Timeline heading and search */}
        <div className="mb-5 flex flex-col justify-between gap-4 xl:flex-row xl:items-center">

          <div className="min-w-0">
            <div className="flex items-start gap-3">
              <div
                className="
        flex h-10 w-10 shrink-0 items-center justify-center
        rounded-xl border
      "
                style={{
                  background:
                    "color-mix(in srgb, var(--hotel-primary) 10%, var(--surface))",
                  borderColor:
                    "color-mix(in srgb, var(--hotel-primary) 18%, transparent)",
                  color: "var(--hotel-primary)",
                }}
              >
                <CalendarDays size={23} strokeWidth={1.9} />
              </div>

              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] font-semibold leading-relaxed tracking-tight text-(--text-primary) sm:text-[15px]">
                  <span>{date(start)}</span>
                  <span className="text-(--text-muted)">—</span>
                  <span>{date(addDays(start, days - 1))}</span>
                </p>

                <p className="mt-1 text-[13px] leading-relaxed text-(--text-secondary)">
                  {days}-day reservation overview
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {/* Server-side room search */}
            <div className="relative w-full sm:w-72">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-(--text-muted)"
              />

              <input
                type="search"
                value={roomSearch}
                onChange={(e) => changeSearch(e.target.value)}
                placeholder="Search room, type, status, floor..."
                aria-label="Search rooms"
                className="
                  h-10 w-full rounded-xl border border-(--border)
                  bg-(--surface-raised) pl-9 pr-3
                  text-xs text-(--text-primary)
                  outline-none transition-all
                  placeholder:text-(--text-muted)
                  focus:border-(--hotel-primary)
                  focus:ring-2 focus:ring-(--hotel-primary)/15
                "
              />
            </div>

            <Button
              size="sm"
              variant="secondary"
              onClick={refresh}
              title="Refresh timeline"
              className="h-10 shrink-0"
            >
              <RefreshCw size={15} />
              Refresh
            </Button>
          </div>
        </div>

        {/* Summary */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="
                rounded-lg border border-(--border)
                bg-(--surface-muted) px-3 py-2
                text-xs font-semibold text-(--text-secondary)
              "
            >
              {totalRooms} total rooms
            </span>

            <span
              className="
                rounded-lg border border-(--border)
                bg-(--surface-muted) px-3 py-2
                text-xs font-semibold text-(--text-secondary)
              "
            >
              {rooms.data.length} shown on this page
            </span>
          </div>

          {frontDesk && (
            <span
              className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold"
              style={{
                borderColor:
                  "color-mix(in srgb, var(--hotel-accent) 30%, var(--border))",
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-accent) 10%, var(--surface))",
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
          onRetry={refresh}
        />

        {loading ? (
          <Spinner label="Loading the calendar..." />
        ) : rooms.data.length === 0 ? (
          <EmptyState
            message={
              roomSearch.trim()
                ? "No rooms match your search."
                : "No rooms to show."
            }
          />
        ) : (
          <>
            {/* Timeline grid */}
            <div className="overflow-hidden rounded-2xl border border-(--border) bg-(--surface) shadow-(--shadow-card)">
              <div className="overflow-x-auto">
                <div style={{ minWidth: gridWidth }}>
                  {/* Date header */}
                  <div className="flex border-b border-(--border) bg-(--surface-muted)">
                    <div
                      style={{ width: LABEL_W }}
                      className="
                        shrink-0 px-3 py-3
                        text-xs font-bold uppercase tracking-wider
                        text-(--text-secondary)
                      "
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
                            shrink-0 border-l border-(--border)
                            py-2 text-center transition-colors duration-200
                            ${isToday
                              ? "bg-brand-50 text-brand-700"
                              : "text-(--text-secondary)"
                            }
                          `}
                        >
                          <span className="block text-[10px] font-medium uppercase">
                            {new Date(`${d}T00:00:00Z`).toLocaleDateString(
                              "en",
                              {
                                weekday: "short",
                                timeZone: "UTC",
                              },
                            )}
                          </span>

                          <span
                            className={`mt-0.5 block text-sm ${isToday ? "font-bold" : "font-semibold"
                              }`}
                          >
                            {Number(dd)}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* One lane per room on the current page */}
                  {rooms.data.map((room) => {
                    const bars = byRoom.get(room.room_id) ?? [];

                    return (
                      <div
                        key={room.room_id}
                        className="
                          flex items-stretch border-b border-(--border)
                          last:border-b-0 transition-colors duration-200
                          hover:bg-(--surface-muted)/50
                        "
                      >
                        <div
                          style={{ width: LABEL_W }}
                          className="
                            flex shrink-0 flex-col justify-center
                            border-r border-(--border)
                            bg-(--surface) px-3 py-2
                          "
                        >
                          <span className="text-sm font-bold text-(--text-primary)">
                            {room.room_number}
                          </span>

                          <span className="mt-0.5 text-[13px] text-(--text-secondary)">
                            {room.room_type}
                          </span>

                          {room.floor !== undefined && room.floor !== null && (
                            <span className="mt-0.5 text-xs text-(--text-muted)">
                              Floor {room.floor}
                            </span>
                          )}
                        </div>

                        <div
                          className="relative"
                          style={{
                            width: days * COL_W,
                            minHeight: 52,
                          }}
                        >
                          {/* Day cells */}
                          {dayList.map((d, i) => (
                            <div
                              key={d}
                              style={{
                                left: i * COL_W,
                                width: COL_W,
                              }}
                              className={`
                                absolute inset-y-0 border-l border-(--border)
                                transition-colors duration-200
                                ${d === today() ? "bg-brand-50/40" : ""}
                                ${frontDesk
                                  ? "cursor-pointer hover:bg-brand-100/60"
                                  : ""
                                }
                              `}
                              title={
                                frontDesk
                                  ? `New booking · Room ${room.room_number} · ${d}`
                                  : undefined
                              }
                            />
                          ))}

                          {/* Booking bars: half-open [check_in, check_out) */}
                          {bars.map((b) => {
                            const s = Math.max(0, diffDays(start, b.check_in));

                            const e = Math.min(
                              days,
                              diffDays(start, b.check_out),
                            );

                            const width = e - s;

                            if (width <= 0) {
                              return null;
                            }

                            return (
                              <button
                                key={b.booking_id}
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  setOpenId(b.booking_id);
                                }}
                                title={`${b.guest_name} · ${b.booking_status} · ${date(b.check_in)} → ${date(b.check_out)}`}
                                style={{
                                  left: s * COL_W + 2,
                                  width: width * COL_W - 4,
                                  top: 8,
                                  bottom: 8,
                                }}
                                className={`
                                  absolute z-10 flex items-center
                                  overflow-hidden rounded-lg px-2
                                  text-xs font-semibold shadow-sm
                                  ring-1 ring-black/5
                                  transition-[filter,transform,box-shadow]
                                  duration-200
                                  hover:z-20 hover:brightness-105 hover:shadow-md
                                  ${BAR_TONE[b.booking_status] ?? "bg-slate-300"
                                  }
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

            {/* Pagination */}
            <div
              className="
              mt-4 flex flex-col gap-3
              border-t border-(--border) pt-4
              sm:flex-row sm:items-center sm:justify-between
            "
            >
              <div className="text-[13px] text-(--text-secondary)">
                Showing{" "}
                <span className="font-bold text-(--text-primary)">
                  {totalRooms === 0 ? 0 : (page - 1) * TIMELINE_PAGE_SIZE + 1}
                  {"–"}
                  {Math.min(page * TIMELINE_PAGE_SIZE, totalRooms)}
                </span>{" "}
                of{" "}
                <span className="font-bold text-(--text-primary)">
                  {totalRooms}
                </span>{" "}
                rooms
              </div>

              <div className="flex items-center justify-between gap-3 sm:justify-end">
                <span className="text-[13px] font-semibold text-(--text-secondary)">
                  Page {page} of {Math.max(totalPages, 1)}
                </span>

                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!rooms.hasPrevious || rooms.loading}
                    onClick={() => setPage((value) => Math.max(1, value - 1))}
                    className="h-9"
                  >
                    <ChevronLeft size={15} />
                    Previous
                  </Button>

                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!rooms.hasNext || rooms.loading}
                    onClick={() => setPage((value) => value + 1)}
                    className="h-9"
                  >
                    Next
                    <ChevronRight size={15} />
                  </Button>
                </div>
              </div>
            </div>
          </>
        )}

        {/* Legend */}
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-(--border) pt-4 text-xs">
          <Legend tone="bg-amber-400" label="Confirmed" />
          <Legend tone="bg-blue-500" label="Checked in" />
          <Legend tone="bg-slate-400" label="Checked out" />

          <span className="text-[13px] text-(--text-muted)">
            Checkout day is a turnover day — bars end where the next stay can
            begin.
          </span>
        </div>
      </Card>

      {openId && (
        <BookingDetail
          bookingId={openId}
          onClose={() => setOpenId(null)}
          onChanged={() => {
            calendar.reload();
            rooms.reload();
          }}
        />
      )}
    </>
  );
}

function Legend({ tone, label }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className={`inline-block h-2.5 w-2.5 rounded-full ${tone}`} />
      <span className="font-medium text-(--text-secondary)">{label}</span>
    </span>
  );
}

const AVAILABILITY_PAGE_SIZE = 20;

function usePagedAvailableRooms(filters, search, page, enabled) {
  const [data, setData] = useState(null);

  const [meta, setMeta] = useState({
    page: 1,
    limit: AVAILABILITY_PAGE_SIZE,
    total: 0,
    pages: 0,
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const requestId = useRef(0);
  const pageCache = useRef(new Map());
  const inFlight = useRef(new Map());

  const normalizedSearch = search.trim();

  const filterKey = JSON.stringify({
    check_in: filters.check_in,
    check_out: filters.check_out,
    capacity: Number(filters.guests) || 1,
    room_type: filters.room_type || "",
  });

  useEffect(() => {
    const timer = setTimeout(
      () => {
        setDebouncedSearch(normalizedSearch);
      },
      normalizedSearch ? 350 : 0,
    );

    return () => clearTimeout(timer);
  }, [normalizedSearch]);

  const makeCacheKey = useCallback(
    (targetPage, currentRefreshKey) =>
      `${currentRefreshKey}::${filterKey}::${debouncedSearch}::${targetPage}`,
    [filterKey, debouncedSearch],
  );

  const makeParams = useCallback(
    (targetPage) => {
      const params = new URLSearchParams({
        check_in: filters.check_in,
        check_out: filters.check_out,
        capacity: String(Number(filters.guests) || 1),
        page: String(targetPage),
        limit: String(AVAILABILITY_PAGE_SIZE),
      });

      if (filters.room_type) {
        params.set("room_type", filters.room_type);
      }

      if (debouncedSearch) {
        params.set("search", debouncedSearch);
      }

      return params;
    },
    [
      filters.check_in,
      filters.check_out,
      filters.guests,
      filters.room_type,
      debouncedSearch,
    ],
  );

  const fetchPage = useCallback(
    async (targetPage, currentRefreshKey) => {
      const cacheKey = makeCacheKey(targetPage, currentRefreshKey);

      const cached = pageCache.current.get(cacheKey);

      if (cached) {
        return cached;
      }

      const existingRequest = inFlight.current.get(cacheKey);

      if (existingRequest) {
        return existingRequest;
      }

      const request = api
        .get(`/rooms/available?${makeParams(targetPage)}`)
        .then((response) => {
          const result = {
            data: response.data?.data ?? [],
            meta: response.data?.meta ?? {
              page: targetPage,
              limit: AVAILABILITY_PAGE_SIZE,
              total: 0,
              pages: 0,
            },
          };

          pageCache.current.set(cacheKey, result);

          return result;
        })
        .finally(() => {
          inFlight.current.delete(cacheKey);
        });

      inFlight.current.set(cacheKey, request);

      return request;
    },
    [makeCacheKey, makeParams],
  );

  useEffect(() => {
    if (!enabled) {
      setData(null);
      setMeta({
        page: 1,
        limit: AVAILABILITY_PAGE_SIZE,
        total: 0,
        pages: 0,
      });
      setLoading(false);
      setError("");
      return;
    }

    let cancelled = false;
    const currentRequest = ++requestId.current;
    const currentRefreshKey = refreshKey;

    const cacheKey = makeCacheKey(page, currentRefreshKey);

    setError("");

    const cached = pageCache.current.get(cacheKey);

    if (cached) {
      setData(cached.data);
      setMeta(cached.meta);
      setLoading(false);

      return () => {
        cancelled = true;
      };
    }

    setData(null);
    setLoading(true);

    fetchPage(page, currentRefreshKey)
      .then((result) => {
        if (cancelled || currentRequest !== requestId.current) {
          return;
        }

        setData(result.data);
        setMeta(result.meta);
      })
      .catch((err) => {
        if (!cancelled && currentRequest === requestId.current) {
          setError(errorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled && currentRequest === requestId.current) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, page, refreshKey, makeCacheKey, fetchPage]);

  // Prefetch the next page without interrupting the current view.
  useEffect(() => {
    if (!enabled || loading || !data || meta.page >= meta.pages) {
      return;
    }

    const nextPage = page + 1;
    const cacheKey = makeCacheKey(nextPage, refreshKey);

    if (pageCache.current.has(cacheKey) || inFlight.current.has(cacheKey)) {
      return;
    }

    fetchPage(nextPage, refreshKey).catch(() => {
      // Prefetch failure must not interrupt the visible results.
    });
  }, [
    enabled,
    loading,
    data,
    meta.page,
    meta.pages,
    page,
    refreshKey,
    makeCacheKey,
    fetchPage,
  ]);

  const reload = useCallback(() => {
    setRefreshKey((value) => value + 1);
  }, []);

  return {
    data: data ?? [],
    meta,
    loading,
    error,
    reload,
    hasPrevious: page > 1,
    hasNext: page < meta.pages,
    isUpdating: loading && data === null,
  };
}

/* ============================================================ availability */

/* ============================================================ availability */

function Availability() {
  const [form, setForm] = useState({
    check_in: today(),
    check_out: today(1),
    guests: 1,
    room_type: "",
  });

  const [appliedFilters, setAppliedFilters] = useState(null);
  const [roomSearch, setRoomSearch] = useState("");
  const [page, setPage] = useState(1);

  const set = (key) => (e) => {
    setForm((current) => ({
      ...current,
      [key]: e.target.value,
    }));
  };

  const validDates =
    form.check_in &&
    form.check_out &&
    form.check_out > form.check_in;

  const validGuests =
    form.guests !== "" &&
    Number(form.guests) >= 1 &&
    Number(form.guests) <= 20;

  const valid = validDates && validGuests;

  const results = usePagedAvailableRooms(
    appliedFilters ?? form,
    roomSearch,
    page,
    appliedFilters !== null,
  );

  function search(event) {
    event?.preventDefault();

    if (!valid) return;

    setPage(1);
    setAppliedFilters({
      ...form,
      guests: Number(form.guests) || 1,
    });
  }

  function changeRoomSearch(value) {
    setRoomSearch(value);
    setPage(1);
  }

  function refresh() {
    results.reload();
  }

  const totalRooms = results.meta.total;
  const totalPages = results.meta.pages;

  return (
    <Card
      title="Find an available room"
      className="relative z-30 min-h-80"
    >
      {/* Intro */}
      <div className="mb-2 flex items-start gap-3">
        <div
          className="
          flex h-11 w-11 shrink-0 items-center justify-center
          rounded-2xl border border-(--hotel-primary)/15
          bg-(--hotel-primary)/10
          text-(--hotel-primary)
        "
        >
          <Search size={21} />
        </div>

        <div className="min-w-0 pt-0.5">
          <h3 className="text-sm font-bold text-(--text-primary)">
            Discover your available rooms
          </h3>

          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-(--text-secondary)">
            Select your stay dates, guest count and preferred room type
            to find the perfect room for your reservation.
          </p>
        </div>
      </div>

      <form onSubmit={search} className="relative space-y-5 pt-8">
        <ErrorBanner message={results.error} />

        {/* Search filters */}
        <div
          className="
          relative z-30 grid gap-5
          rounded-2xl border border-(--border)
          bg-(--surface-muted)/80
          p-4 sm:p-5
          sm:grid-cols-2 lg:grid-cols-4
        "
        >
          <Field label="Check-in" required>
            <Input
              type="date"
              value={form.check_in}
              onChange={set("check_in")}
              required
            />
          </Field>

          <Field
            label="Check-out"
            required
            error={
              form.check_out && !validDates
                ? "Check-out must be after check-in."
                : undefined
            }
          >
            <Input
              type="date"
              value={form.check_out}
              min={form.check_in || undefined}
              onChange={set("check_out")}
              required
            />
          </Field>

          <Field
            label="Guests"
            required
            error={
              form.guests === "" || Number(form.guests) < 1
                ? "At least 1 guest is required."
                : Number(form.guests) > 20
                  ? "Maximum 20 guests are allowed."
                  : undefined
            }
          >
            <Input
              type="number"
              min="1"
              max="20"
              value={form.guests}
              onChange={set("guests")}
              required
            />
          </Field>

          <Field label="Room type">
            <Select
              value={form.room_type}
              onChange={set("room_type")}
              menuPlacement={appliedFilters === null ? "top" : "bottom"}
            >
              <option value="">Any type</option>
              <option>Standard</option>
              <option>Deluxe</option>
              <option>Suite</option>
            </Select>
          </Field>
        </div>

        {/* Search action */}
        <div
          className="
          flex flex-col-reverse gap-3
          border-t border-(--border)/70
          pt-4 sm:flex-row sm:items-center sm:justify-between
        "
        >
          <p className="text-xs text-(--text-muted)">
            <span className="font-semibold text-(--text-secondary)">
              Quick tip:
            </span>{" "}
            Choose your dates to check live room availability.
          </p>

          <Button
            type="submit"
            disabled={!valid || results.loading}
            className="min-h-11 w-full justify-center px-6 sm:w-auto"
          >
            <Search size={16} />
            {results.loading ? "Searching..." : "Search availability"}
          </Button>
        </div>
      </form>

      {appliedFilters !== null && (
        <div className="mt-6 border-t border-(--border) pt-5">
          {/* Results heading */}
          <div className="mb-4 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Grid2X2 size={19} className="text-brand-600 mt-1" />

                <h3 className="text-base font-bold text-(--text-primary)">
                  Available rooms
                </h3>
              </div>

              <p className="mt-1.5 pl-6 text-xs text-(--text-secondary)">
                {date(appliedFilters.check_in)}
                {" → "}
                {date(appliedFilters.check_out)}
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              {/* Server-side room search */}
              <div className="relative w-full sm:w-72">
                <Search
                  size={16}
                  className="
                    pointer-events-none absolute left-3 top-1/2
                    -translate-y-1/2 text-(--text-muted)
                  "
                />

                <input
                  type="search"
                  value={roomSearch}
                  onChange={(e) => changeRoomSearch(e.target.value)}
                  placeholder="Search room, type, floor..."
                  aria-label="Search available rooms"
                  maxLength={100}
                  className="
                    h-10 w-full rounded-xl
                    border border-(--border)
                    bg-(--surface-raised)
                    pl-9 pr-3 text-xs
                    text-(--text-primary)
                    outline-none transition-all
                    placeholder:text-(--text-muted)
                    focus:border-(--hotel-primary)
                    focus:ring-2 focus:ring-(--hotel-primary)/15
                  "
                />
              </div>

              <Button
                size="sm"
                variant="secondary"
                onClick={refresh}
                disabled={results.loading}
                title="Refresh availability"
                className="h-10 shrink-0"
              >
                <RefreshCw size={15} />
                Refresh
              </Button>
            </div>
          </div>

          {/* Result summary */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="
                rounded-lg border border-(--border)
                bg-(--surface-muted) px-3 py-2
                text-xs font-semibold text-(--text-secondary)
              "
              >
                {totalRooms} available rooms
              </span>

              <span
                className="
                rounded-lg border border-(--border)
                bg-(--surface-muted) px-3 py-2
                text-xs font-semibold text-(--text-secondary)
              "
              >
                {results.data.length} shown on this page
              </span>
            </div>

            <span
              className="
              text-xs font-medium text-(--text-secondary)
            "
            >
              Capacity: {appliedFilters.guests} guest(s)
            </span>
          </div>

          <ErrorBanner message={results.error} onRetry={refresh} />

          {results.loading && results.data.length === 0 ? (
            <Spinner label="Searching available rooms..." />
          ) : results.data.length === 0 ? (
            <EmptyState
              message={
                roomSearch.trim()
                  ? "No available rooms match your search."
                  : "No rooms are free for those dates. Try a different date range or room type."
              }
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <Table
                  columns={[
                    {
                      key: "room_number",
                      header: "Room",
                      nowrap: true,
                      render: (room) => (
                        <span className="font-semibold text-(--text-primary)">
                          {room.room_number}
                        </span>
                      ),
                    },
                    {
                      key: "room_type",
                      header: "Type",
                    },
                    {
                      key: "floor",
                      header: "Floor",
                      align: "right",
                    },
                    {
                      key: "capacity",
                      header: "Sleeps",
                      align: "right",
                    },
                    {
                      key: "price_per_night",
                      header: "Per night",
                      align: "right",
                      render: (room) => (
                        <span className="font-semibold text-(--text-primary)">
                          {money(room.price_per_night)}
                        </span>
                      ),
                    },
                    {
                      key: "status",
                      header: "Now",
                      render: (room) => <Badge status={room.status} />,
                    },
                  ]}
                  rows={results.data}
                  keyOf={(room) => room.room_id}
                  empty="No rooms match your search."
                />
              </div>

              {/* Pagination */}
              <div
                className="
                mt-4 flex flex-col gap-3
                border-t border-(--border) pt-4
                sm:flex-row sm:items-center sm:justify-between
              "
              >
                <div className="text-xs text-(--text-secondary)">
                  Showing{" "}
                  <span className="font-bold text-(--text-primary)">
                    {(page - 1) * AVAILABILITY_PAGE_SIZE + 1}
                    {"–"}
                    {Math.min(page * AVAILABILITY_PAGE_SIZE, totalRooms)}
                  </span>{" "}
                  of{" "}
                  <span className="font-bold text-(--text-primary)">
                    {totalRooms}
                  </span>{" "}
                  available rooms
                </div>

                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  <span className="text-xs font-semibold text-(--text-secondary)">
                    Page {page} of {Math.max(totalPages, 1)}
                  </span>

                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!results.hasPrevious || results.loading}
                      onClick={() => setPage((value) => Math.max(1, value - 1))}
                      className="h-9"
                    >
                      <ChevronLeft size={15} />
                      Previous
                    </Button>

                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!results.hasNext || results.loading}
                      onClick={() => setPage((value) => value + 1)}
                      className="h-9"
                    >
                      Next
                      <ChevronRight size={15} />
                    </Button>
                  </div>
                </div>
              </div>
            </>
          )}

          {results.loading && results.data.length > 0 && (
            <p className="mt-2 text-right text-xs text-(--text-muted)">
              Updating results...
            </p>
          )}

          {results.data.length > 0 && (
            <p className="mt-3 text-xs text-(--text-secondary)">
              {totalRooms} room{totalRooms === 1 ? "" : "s"} available for{" "}
              {date(appliedFilters.check_in)} → {date(appliedFilters.check_out)}
              .
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
