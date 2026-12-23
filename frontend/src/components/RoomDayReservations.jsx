/**
 * Every reservation behind one Room Matrix "booked" number.
 *
 * The matrix cell says "3 booked" for a room category on one night. This is
 * those 3 stays, as a list - guest, phone, room, dates, status - not just the
 * first one that happens to match. From a row you can open the full booking
 * (with its actions) or the guest's history.
 *
 * The list comes from GET /bookings/occupancy, which applies the same overlap
 * rule as the calendar feed the matrix is counted from.
 */
import { useResource } from "../hooks/useResource.js";
import { date } from "../lib/format.js";
import Spinner from "./Spinner.jsx";
import ErrorBanner from "./ErrorBanner.jsx";
import { Badge, Button, Modal, Table } from "./ui.jsx";

export default function RoomDayReservations({
  day,
  roomType,
  expectedCount,
  canSeeGuests,
  onClose,
  onOpenBooking,
  onOpenGuest,
}) {
  const params = new URLSearchParams({
    date: day,
    room_type: roomType,
  });

  const list = useResource(`/bookings/occupancy?${params}`);
  const rows = list.data?.data ?? [];

  const columns = [
    {
      key: "display_booking_number",
      header: "Booking",
      nowrap: true,
      render: (b) =>
        `BKG-${String(b.display_booking_number).padStart(3, "0")}`,
    },
    {
      key: "guest_name",
      header: "Guest",
      render: (b) => (
        <span>
          <span className="font-semibold text-slate-900">
            {b.guest_name}
          </span>

          <span className="mt-0.5 block text-xs text-slate-500">
            {b.guest_phone}
          </span>

          {b.guest_email && (
            <span className="block text-xs text-slate-400">
              {b.guest_email}
            </span>
          )}
        </span>
      ),
    },
    {
      key: "room_number",
      header: "Room",
      nowrap: true,
    },
    {
      key: "stay",
      header: "Stay",
      nowrap: true,
      render: (b) => (
        <span>
          {date(b.check_in)} → {date(b.check_out)}

          <span className="block text-xs text-slate-400">
            {b.nights} night{Number(b.nights) === 1 ? "" : "s"}
          </span>
        </span>
      ),
    },
    {
      key: "party",
      header: "Guests",
      nowrap: true,
      render: (b) =>
        `${b.adults} adult${b.adults === 1 ? "" : "s"}` +
        (b.children > 0
          ? `, ${b.children} child${b.children === 1 ? "" : "ren"}`
          : ""),
    },
    {
      key: "booking_status",
      header: "Status",
      nowrap: true,
      render: (b) => <Badge status={b.booking_status} />,
    },
    {
      key: "actions",
      header: "",
      nowrap: true,
      render: (b) => (
        <span className="flex gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={(event) => {
              event.stopPropagation();
              onOpenBooking(b.booking_id);
            }}
          >
            Open
          </Button>

          {canSeeGuests && (
            <Button
              size="sm"
              variant="ghost"
              onClick={(event) => {
                event.stopPropagation();

                onOpenGuest({
                  guest_id: b.guest_id,
                  full_name: b.guest_name,
                });
              }}
            >
              Guest history
            </Button>
          )}
        </span>
      ),
    },
  ];

  // The matrix shows rooms under maintenance as Blocked and leaves their
  // stays out of "booked"; this list shows every stay, so say why they differ.
  const differs =
    !list.loading &&
    !list.error &&
    rows.length !== expectedCount;

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`${roomType} · ${date(day)}`}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <ErrorBanner
        message={list.error}
        onRetry={list.reload}
      />

      {list.loading ? (
        <Spinner label="Loading reservations..." />
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            {rows.length} reservation
            {rows.length === 1 ? "" : "s"} occupying{" "}
            {roomType} on this night.
          </p>

          <Table
            columns={columns}
            rows={rows}
            keyOf={(b) => b.booking_id}
            onRowClick={(b) => onOpenBooking(b.booking_id)}
            empty="No reservations for this night."
          />

          {differs && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              The matrix shows {expectedCount} booked because rooms
              under maintenance count as Blocked there. This list
              shows every stay on the night.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
