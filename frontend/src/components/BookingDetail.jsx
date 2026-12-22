/**
 * §28 / §29 / §30  One stay, everything about it.
 *
 * This panel is where the receptionist actually works: the state of the
 * booking, what it costs, what has been paid, and the one or two actions that
 * are legal right now.
 *
 * TWO RULES IT FOLLOWS THROUGHOUT:
 *
 *  1. Only legal actions are offered. The buttons come from the booking's
 *     current status, matching the server's state machine - so the screen
 *     never invites someone to do something that will be refused.
 *
 *  2. Every figure is the server's. Nothing here adds, multiplies or rounds
 *     money. React formats what the API sends; duplicating the billing rules
 *     in a component is how two parts of a system start disagreeing about what
 *     a guest owes.
 */
import { useState } from "react";
import { useResource, useMutation } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { date, dateTime, money } from "../lib/format.js";
import GuestProfile from "./GuestProfile.jsx";
import Spinner from "./Spinner.jsx";
import ErrorBanner from "./ErrorBanner.jsx";
import {
  Badge, Button, Card, Detail, Field, Input, Modal, Select, Table, EmptyState,
} from "./ui.jsx";

import { useToast } from "../components/common/ToastProvider.jsx";
import { useBranding } from "../context/BrandingContext.jsx";
import { printReservationConfirmation } from "../lib/printDocuments.js";
import { FileDown, Printer } from "lucide-react";
import { Plus, Pencil, Ban, History } from "lucide-react";
import { api } from "../lib/api.js";

const PAYMENT_METHODS = ["Cash", "Card", "UPI", "NetBanking", "Wallet"];

function bookingNumber(value) {
  return `BKG-${String(value).padStart(3, "0")}`;
}

function sourceLabel(value) {
  const labels = {
    WalkIn: "Walk-in",
    Phone: "Phone",
    Website: "Website",
    BookingCom: "Booking.com",
    Expedia: "Expedia",
    Other: "Other",
  };

  return labels[value] || value || "—";
}

function GroupRoomCard({
  item,
  activeBookingId,
  onNavigate,
}) {
  const override = item.pricing_override_snapshot;
  const ratePlan = item.rate_plan_snapshot;

  const isCurrent =
    String(item.booking_id) === String(activeBookingId);

  return (
    <div
      className={`hms-detail-hover rounded-xl border p-4 ${isCurrent
        ? "hms-detail-selected"
        : "border-(--border) bg-(--surface)"
        }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-base font-bold text-(--text-primary)">
            Room {item.room_number}
          </p>
          <p className="mt-1 text-xs text-(--text-secondary)">
            {item.room_type || "Room"} · {item.nights} nights
          </p>
        </div>

        <div className="flex flex-col items-end gap-2">
          <Badge status={item.booking_status} />
          {isCurrent && (
            <span className="text-[10px] font-bold uppercase tracking-wide hms-detail-brand-text">
              Current booking
            </span>
          )}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3">
        <Detail label="Booking">
          {bookingNumber(item.display_booking_number)}
        </Detail>

        <Detail label="Guests">
          {item.adults} adults, {item.children} children
        </Detail>

        <Detail label="Rate plan">
          {ratePlan?.name || "Base room rate"}
        </Detail>

        <Detail label="Pricing mode">
          {override?.pricing_mode || "Standard"}
        </Detail>
      </div>

      {override && (
        <div className="mt-3 rounded-lg bg-(--surface-muted) p-3">
          <p className="text-xs font-bold text-(--text-secondary)">
            Pricing adjustment
          </p>

          <div className="mt-2 space-y-1">
            <Detail label="Original total">
              {money(override.original_room_total)}
            </Detail>

            {override.custom_room_total != null && (
              <Detail label="Custom total">
                {money(override.custom_room_total)}
              </Detail>
            )}

            {Number(override.discount_amount) > 0 && (
              <Detail label="Discount">
                − {money(override.discount_amount)}
              </Detail>
            )}

            <Detail label="Final room total" strong>
              {money(override.final_room_total)}
            </Detail>
          </div>

          {override.reason && (
            <p className="mt-2 border-t border-(--border) pt-2 text-xs text-(--text-secondary)">
              Reason: {override.reason}
            </p>
          )}
        </div>
      )}

      <div className="mt-3 grid grid-cols-2 gap-3 border-t border-(--border) pt-3">
        <Detail label="Payable">
          {money(item.payable)}
        </Detail>
        <Detail label="Paid">
          {money(item.paid)}
        </Detail>
        <Detail label="Refunded">
          {money(item.refunded)}
        </Detail>
        <Detail label="Balance due" strong>
          {money(item.balance)}
        </Detail>
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="text-sm font-bold text-(--text-primary)">
          Room total: {money(item.room_charge)}
        </span>

        {!isCurrent && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onNavigate?.(item.booking_id)}
            disabled={!onNavigate}
          >
            Open booking
          </Button>
        )}
      </div>
    </div>
  );
}

export default function BookingDetail({ bookingId, onClose, onChanged, onNavigateBooking }) {
  const { role } = useAuth();
  const { branding } = useBranding();
  const { showToast } = useToast();
  const frontDesk = ["Admin", "Manager", "Receptionist"].includes(role);
  const money_roles = ["Admin", "Manager", "Accountant", "Receptionist"];
  const canTakeMoney = money_roles.includes(role);
  // Refunding is the reversal of money already taken - the same bar the
  // server enforces on PATCH /payments/:id/status (Manager, Accountant, and
  // Admin implicitly). A receptionist who can take a payment cannot also
  // reverse it.
  const canRefund = ["Admin", "Manager", "Accountant"].includes(role);

  const booking = useResource(`/bookings/${bookingId}`);
  const canReadCharges = [
    "Admin", "Manager", "Receptionist", "Accountant",
  ].includes(role);

  const chargesResource = useResource(
    `/bookings/${bookingId}/charges`,
    {
      enabled: canReadCharges && Boolean(bookingId),
    }
  );

  const { run, busy, error, setError } = useMutation();

  const [paying, setPaying] = useState(false);
  const [refunding, setRefunding] = useState(null);
  const [invoicing, setInvoicing] = useState(false);
  const [viewingGuest, setViewingGuest] = useState(false);
  // Same readers the server allows on GET /guests/:id/overview.
  const canSeeGuests = ["Admin", "Manager", "Receptionist", "Accountant"].includes(role);

  const [downloadingPdf, setDownloadingPdf] = useState(false);

  function refresh() {
    booking.reload();
    if (canReadCharges) chargesResource.reload();
    onChanged?.();
  }

  async function downloadInvoicePdf() {
    if (!b?.invoice) return;

    try {
      setDownloadingPdf(true);

      const response = await api.get(
        `/invoices/${bookingId}/pdf`,
        { responseType: "blob" }
      );

      const url = window.URL.createObjectURL(
        new Blob([response.data], { type: "application/pdf" })
      );

      const link = document.createElement("a");
      link.href = url;
      link.download = `Invoice-${b.invoice.invoice_id}.pdf`;

      document.body.appendChild(link);
      link.click();
      link.remove();

      window.URL.revokeObjectURL(url);
    } catch (error) {
      showToast({
        title: "PDF download failed",
        message:
          error.response?.data?.message ||
          "Unable to download invoice PDF.",
        type: "error",
      });
    } finally {
      setDownloadingPdf(false);
    }
  }

  /** POST to a named action, then reload so the screen shows what is now true. */
  async function action(path, confirmText) {
    if (confirmText && !window.confirm(confirmText)) return;
    setError("");
    const result = await run((api) => api.post(`/bookings/${bookingId}/${path}`));
    if (result.ok) refresh();
  }

  if (booking.loading) {
    return (
      <Modal open title="Booking" onClose={onClose}>
        <div className="flex min-h-64 items-center justify-center rounded-2xl bg-slate-50/80">
          <Spinner label="Loading booking..." />
        </div>
      </Modal>
    );
  }

  const b = booking.data;

  if (!b) {
    return (
      <Modal open title="Booking" onClose={onClose}
        footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
        <ErrorBanner message={booking.error || "Not found."} onRetry={booking.reload} />
      </Modal>
    );
  }

  const status = b.booking_status;
  const owes = Number(b.balance) > 0;

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`BKG-${String(b.display_booking_number).padStart(3, "0")} · ${b.guest_name}`}
      footer={
        <div className="flex w-full flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {status !== "Cancelled" && (
              <Button variant="secondary" onClick={() => printReservationConfirmation(b, branding)}>
                <span className="inline-flex items-center gap-2"><Printer size={15} /> Print confirmation</span>
              </Button>
            )}
            {canSeeGuests && (
              <Button variant="secondary" onClick={() => setViewingGuest(true)}>
                Guest history
              </Button>
            )}
            {/* Only the transitions the server allows from this status. */}
            {frontDesk && status === "Confirmed" && (
              <>
                <Button onClick={() => action("check-in")} disabled={busy}>
                  <span className="inline-flex items-center gap-2">
                    <span aria-hidden="true">↗</span> Check in
                  </span>
                </Button>
                <Button
                  variant="danger"
                  disabled={busy}
                  onClick={() => action("cancel", "Cancel this booking? The room goes back on sale.")}
                >
                  Cancel booking
                </Button>
              </>
            )}
            {frontDesk && status === "CheckedIn" && (
              <Button
                onClick={() => action(
                  "check-out",
                  owes ? `This stay still owes ${money(b.balance)}. Check out anyway?` : null
                )}
                disabled={busy}
              >
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden="true">↙</span> Check out
                </span>
              </Button>
            )}
            {(status === "CheckedOut" || status === "Cancelled") && (
              <span className="text-sm text-slate-500">
                This stay is closed. Nothing further can change.
              </span>
            )}
          </div>
          <Button variant="secondary" onClick={onClose}>Close</Button>
        </div>
      }
    >
      <div className="space-y-5">
        <ErrorBanner message={error} />

        {/* Reservation group overview */}
        {b.reservation_group && (
          <>
            <Card title="Reservation group">
              <div className="rounded-2xl border border-(--border) bg-(--surface-muted) p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-(--text-muted)">
                      Group reference
                    </p>

                    <h3 className="mt-1 text-xl font-extrabold tracking-tight text-(--text-primary)">
                      {b.reservation_group.group_reference}
                    </h3>

                    <p className="mt-1 text-sm text-(--text-secondary)">
                      {b.guest_name} · {sourceLabel(b.reservation_group.source)}
                    </p>
                  </div>

                  <Badge status="Active">
                    {b.reservation_group.room_count} rooms
                  </Badge>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-4 border-t border-(--border) pt-4 sm:grid-cols-4">
                  <Detail label="Guest">{b.guest_name}</Detail>

                  <Detail label="Check-in">
                    {date(b.reservation_group.check_in)}
                  </Detail>

                  <Detail label="Check-out">
                    {date(b.reservation_group.check_out)}
                  </Detail>

                  <Detail label="Booking source">
                    {sourceLabel(b.reservation_group.source)}
                  </Detail>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-(--border) bg-(--surface) p-3">
                    <p className="text-xs text-(--text-muted)">
                      Total rooms
                    </p>
                    <p className="mt-1 text-xl font-bold text-(--text-primary)">
                      {b.reservation_group.room_count}
                    </p>
                  </div>

                  <div className="rounded-xl border border-(--border) bg-(--surface) p-3">
                    <p className="text-xs text-(--text-muted)">
                      Group room total
                    </p>
                    <p className="mt-1 text-xl font-bold text-(--text-primary)">
                      {money(b.reservation_group.group_room_total)}
                    </p>
                  </div>
                </div>
              </div>
            </Card>

            {/* Room-wise reservation details */}
            <Card
              title="Rooms in this reservation"
              actions={
                <span className="text-xs text-(--text-muted)">
                  {b.reservation_group.bookings?.length || 0} bookings
                </span>
              }
            >
              <div className="grid gap-3 xl:grid-cols-2">
                {(b.reservation_group.bookings || []).map((item) => (
                  <GroupRoomCard
                    key={item.booking_id}
                    item={item}
                    activeBookingId={b.booking_id}
                    onNavigate={onNavigateBooking}
                  />
                ))}
              </div>
            </Card>
          </>
        )}

        {/* Existing stay overview and account summary */}

        {/* Stay overview and account summary are the two primary work areas. */}
        <div className="grid gap-4 xl:grid-cols-[1.05fr_0.95fr]">
          <Card title="Stay details">
            <div className="hms-detail-brand relative mb-5 overflow-hidden p-4 sm:p-5">
              <div
                className="pointer-events-none absolute -right-8 -top-10 h-36 w-36 rounded-full blur-3xl"
                style={{
                  background:
                    "color-mix(in srgb, var(--hotel-accent) 24%, transparent)",
                }}
              />

              <div className="relative flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] hms-detail-brand-text">
                    Booking overview
                  </p>

                  <h3 className="mt-2 text-2xl font-extrabold tracking-tight text-(--text-primary)">
                    Room {b.room_number}
                  </h3>

                  <p className="mt-1 text-xs font-medium text-(--text-secondary)">
                    {b.room_type} · {b.nights} night{b.nights === 1 ? "" : "s"}
                  </p>
                </div>

                <div className="relative flex flex-col items-end gap-2">
                  <span className="rounded-lg border hms-detail-brand-border bg-(--surface-raised) px-3 py-1.5 text-xs font-bold tabular-nums text-(--text-secondary)">
                    BKG-{String(b.display_booking_number).padStart(3, "0")}
                  </span>
                  <Badge status={status} />
                </div>
              </div>

              <div className="relative mt-5 grid grid-cols-2 gap-3 border-t hms-detail-brand-border pt-4">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-(--text-secondary)">
                    Check in
                  </p>
                  <p className="mt-1 text-sm font-bold text-(--text-primary)">
                    {date(b.check_in)}
                  </p>
                </div>

                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-(--text-secondary)">
                    Check out
                  </p>
                  <p className="mt-1 text-sm font-bold text-(--text-primary)">
                    {date(b.check_out)}
                  </p>
                </div>
              </div>
            </div>

            <div className="grid gap-x-5 gap-y-1 sm:grid-cols-2">
              <Detail label="Guest">{b.guest_name}</Detail>
              <Detail label="Phone">{b.guest_phone || "—"}</Detail>
              <Detail label="Email">{b.guest_email || "—"}</Detail>

              {b.rate_plan_snapshot && (
                <div className="mt-4 rounded-xl border border-(--border) bg-(--surface-muted) p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold uppercase tracking-wide text-(--text-secondary)">
                      Rate plan
                    </p>
                    <Badge status="Active">Snapshot</Badge>
                  </div>

                  <p className="mt-2 text-sm font-bold text-(--text-primary)">
                    {b.rate_plan_snapshot.name}
                  </p>

                  <div className="mt-2 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                    <div>
                      <p className="text-(--text-muted)">Plan code</p>
                      <p className="mt-1 font-semibold text-(--text-primary)">
                        {b.rate_plan_snapshot.code || "—"}
                      </p>
                    </div>
                    <div>
                      <p className="text-(--text-muted)">Meal plan</p>
                      <p className="mt-1 font-semibold text-(--text-primary)">
                        {b.rate_plan_snapshot.meal_plan || "—"}
                      </p>
                    </div>
                    <div>
                      <p className="text-(--text-muted)">Cancellation</p>
                      <p className="mt-1 font-semibold text-(--text-primary)">
                        {b.rate_plan_snapshot.cancellation_type || "—"}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {b.pricing_override_snapshot && (
                <div className="mt-3 rounded-xl border border-(--border) bg-(--surface-muted) p-4">
                  <p className="text-xs font-bold uppercase tracking-wide text-(--text-secondary)">
                    Pricing adjustment
                  </p>

                  <div className="mt-3 space-y-2">
                    <Detail label="Pricing mode">
                      {b.pricing_override_snapshot.pricing_mode}
                    </Detail>
                    <Detail label="Original room total">
                      {money(b.pricing_override_snapshot.original_room_total)}
                    </Detail>
                    {b.pricing_override_snapshot.custom_room_total != null && (
                      <Detail label="Custom room total">
                        {money(b.pricing_override_snapshot.custom_room_total)}
                      </Detail>
                    )}
                    {Number(b.pricing_override_snapshot.discount_amount) > 0 && (
                      <Detail label="Pricing discount">
                        − {money(b.pricing_override_snapshot.discount_amount)}
                      </Detail>
                    )}
                    <Detail label="Final room total" strong>
                      {money(b.pricing_override_snapshot.final_room_total)}
                    </Detail>
                    {b.pricing_override_snapshot.reason && (
                      <p className="border-t border-(--border) pt-2 text-xs text-(--text-secondary)">
                        Reason: {b.pricing_override_snapshot.reason}
                      </p>
                    )}
                  </div>
                </div>
              )}

              <Detail label="Reserved on">{dateTime(b.created_at)}</Detail>
              <Detail label="Room">{b.room_number} · {b.room_type}</Detail>
              <Detail label="Nights">{b.nights}</Detail>
              <Detail label="Check in">{date(b.check_in)}</Detail>
              <Detail label="Check out">{date(b.check_out)}</Detail>
              <Detail label="Guests">
                {b.adults} adult{b.adults === 1 ? "" : "s"}
                {b.children > 0
                  ? `, ${b.children} child${b.children === 1 ? "" : "ren"}`
                  : ""}
              </Detail>
            </div>
            {b.special_request && (
              <div className="hms-detail-soft mt-3 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-(--text-muted)">
                  Special request
                </p>

                <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-(--text-primary)">
                  {b.special_request}
                </p>
              </div>
            )}
          </Card>

          {/* §30 - every number below comes from the server. */}
          <Card
            title="Account summary"
            actions={
              <div className="flex flex-wrap gap-2">

                {/* PDF is available only after a persisted invoice exists */}
                {b.invoice?.invoice_id && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={downloadInvoicePdf}
                    disabled={downloadingPdf}
                  >
                    <span className="inline-flex items-center gap-2">
                      <FileDown size={15} />
                      {downloadingPdf ? "Preparing PDF..." : "Download Invoice PDF"}
                    </span>
                  </Button>
                )}

                {canTakeMoney && status !== "Cancelled" && (
                  <>
                    {!b.invoice && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setInvoicing(true)}
                      >
                        Raise invoice
                      </Button>
                    )}

                    {owes && (
                      <Button
                        size="sm"
                        variant={b.invoice_stale ? "secondary" : "primary"}
                        onClick={() => setPaying(true)}
                      >
                        {b.invoice_stale
                          ? "Take payment (check total first)"
                          : "Take payment"}
                      </Button>
                    )}
                  </>
                )}

              </div>
            }
          >
            <div className="space-y-1">
              <Detail label={`Room · ${b.nights} night${b.nights === 1 ? "" : "s"}`}>
                {money(b.room_charge)}
              </Detail>
              <Detail label="Food / Room service">
                {money(b.food_total)}
              </Detail>
              <Detail label="Additional charges">
                {money(b.additional_total ?? "0")}
              </Detail>

              {b.invoice ? (
                <>
                  <div className="my-3 border-t border-dashed border-slate-200" />
                  <Detail label="Subtotal">{money(b.invoice.subtotal)}</Detail>
                  <Detail label={`GST at ${b.invoice.gst_percent}%`}>{money(b.invoice.gst)}</Detail>
                  {Number(b.invoice.discount) > 0 && (
                    <Detail label="Discount">− {money(b.invoice.discount)}</Detail>
                  )}
                  <Detail label="Invoice total" strong>{money(b.invoice.grand_total)}</Detail>
                  {b.invoice_stale && (
                    <p className="hms-detail-warning my-3 px-3 py-3 text-xs leading-5">
                      A food order was placed after this invoice was raised, so the
                      subtotal, GST and total above do not include it — Room and
                      Food and extras are current, but the invoice total is not.
                      Do not take a payment against this total; cancel and
                      re-raise the invoice first, or ask an administrator.
                    </p>
                  )}
                </>
              ) : (
                <p className="hms-detail-soft my-3 px-3 py-3 text-xs leading-5 text-(--text-secondary)">
                  No invoice raised yet, so the total below is a running estimate
                  and does not include tax.
                </p>
              )}

              <div className="my-3 border-t border-dashed border-slate-200" />
              <div className="hms-detail-payment p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-(--text-secondary)">
                    Payment overview
                  </p>

                  <span className="rounded-full border border-(--border) bg-(--surface-raised) px-2.5 py-1 text-[10px] font-semibold text-(--text-secondary)">
                    Live account
                  </span>
                </div>

                <div className="mt-5 space-y-3">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-(--text-secondary)">Payable</span>
                    <span className="font-semibold tabular-nums text-(--text-primary)">
                      {money(b.payable)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-(--text-secondary)">Paid</span>
                    <span className="font-semibold tabular-nums hms-detail-success">
                      {money(b.paid)}
                    </span>
                  </div>

                  {Number(b.refunded) > 0 && (
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="text-(--text-secondary)">Refunded</span>
                      <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                        {money(b.refunded)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between gap-3 border-t border-(--border) pt-4">
                  <div>
                    <p className="text-xs font-semibold text-(--text-primary)">Balance due</p>
                    <p className="mt-0.5 text-[10px] text-(--text-muted)">Remaining amount</p>
                  </div>

                  <span className={`text-xl font-extrabold tabular-nums tracking-tight ${owes
                    ? "text-rose-600 dark:text-rose-400"
                    : "text-emerald-600 dark:text-emerald-400"
                    }`}>
                    {money(b.balance)}
                  </span>
                </div>
              </div>
            </div>
          </Card>
        </div>

        {canReadCharges && (
          <AdditionalChargesCard
            booking={b}
            resource={chargesResource}
            canManage={frontDesk && !b.invoice && status !== "Cancelled"}
            onChanged={refresh}
          />
        )}

        <Card title="Payment history">
          <Table
            columns={[
              { key: "paid_at", header: "When", nowrap: true, render: (p) => dateTime(p.paid_at) },
              { key: "amount", header: "Amount", align: "right", render: (p) => money(p.amount) },
              { key: "payment_method", header: "Method" },
              {
                key: "payment_status", header: "Status",
                render: (p) => (
                  <span className="inline-flex flex-col items-start gap-1">
                    <Badge status={p.payment_status} />
                    {p.status_reason && (
                      <span className="max-w-48 text-xs leading-5 text-slate-500">{p.status_reason}</span>
                    )}
                  </span>
                )
              },
              { key: "transaction_id", header: "Reference", render: (p) => p.transaction_id || "—" },
              {
                key: "actions", header: "", align: "right", nowrap: true,
                render: (p) => (
                  canRefund && p.payment_status === "Completed" ? (
                    <Button size="sm" variant="danger" onClick={() => setRefunding(p)}>Refund</Button>
                  ) : null
                )
              },
            ]}
            rows={b.payments ?? []}
            keyOf={(p) => p.payment_id}
            empty="Nothing has been paid yet."
          />
        </Card>

        {b.food_orders?.length > 0 && (
          <Card title="Room service">
            <Table
              columns={[
                { key: "order_id", header: "#", nowrap: true },
                { key: "order_time", header: "When", nowrap: true, render: (o) => dateTime(o.order_time) },
                { key: "total_amount", header: "Total", align: "right", render: (o) => money(o.total_amount) },
                { key: "status", header: "Status", render: (o) => <Badge status={o.status} /> },
              ]}
              rows={b.food_orders}
              keyOf={(o) => o.order_id}
              empty="No food ordered."
            />
          </Card>
        )}
      </div>

      {viewingGuest && (
        <GuestProfile
          guest={{ guest_id: b.guest_id, full_name: b.guest_name }}
          onClose={() => setViewingGuest(false)}
        />
      )}

      {paying && (
        <PaymentForm booking={b} onClose={() => setPaying(false)}
          onSaved={() => { setPaying(false); refresh(); }} />
      )}
      {invoicing && (
        <InvoiceForm booking={b} onClose={() => setInvoicing(false)}
          onSaved={() => { setInvoicing(false); refresh(); }} />
      )}
      {refunding && (
        <RefundForm payment={refunding} onClose={() => setRefunding(null)}
          onSaved={() => { setRefunding(null); refresh(); }} />
      )}
    </Modal>
  );
}




const CHARGE_TYPES = [
  "ExtraAdult",
  "ExtraChild",
  "EarlyCheckIn",
  "LateCheckout",
  "DayUse",
  "Custom",
];

function AdditionalChargesCard({
  booking,
  resource,
  canManage,
  onChanged,
}) {
  const [editing, setEditing] = useState(null);
  const [creating, setCreating] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const { run, busy, error } = useMutation();
  const { showToast } = useToast();

  const charges = resource.data?.charges ?? [];
  const audit = resource.data?.audit ?? [];

  async function voidCharge(charge) {
    const reason = window.prompt(
      `Why are you voiding "${charge.description}"?`
    );


    if (reason === null) return;

    if (reason.trim().length < 3) {
      showToast({
        title: "Reason required",
        message: "Void reason must contain at least 3 characters.",
        type: "error",
      });
      return;
    }

    const result = await run((api) =>
      api.post(
        `/bookings/${booking.booking_id}/charges/${charge.charge_id}/void`,
        { reason: reason.trim() }
      )
    );

    if (result.ok) {
      showToast({
        title: "Charge voided",
        message: `${charge.description} has been voided.`,
        type: "success",
      });
      onChanged();
    }
  }

  return (
    <>
      <Card
        title="Additional charges"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setAuditOpen(true)}
            >
              <History size={14} />
              Audit history
            </Button>

            {canManage && (
              <Button
                size="sm"
                onClick={() => setCreating(true)}
              >
                <Plus size={14} />
                Add charge
              </Button>
            )}
          </div>
        }
      >
        <ErrorBanner
          message={error || resource.error}
          onRetry={resource.error ? resource.reload : undefined}
        />

        {resource.loading ? (
          <Spinner label="Loading additional charges..." />
        ) : resource.error && !resource.data ? (
          <p className="py-4 text-sm text-(--text-muted)">
            Additional charges could not be loaded. Please retry.
          </p>
        ) : charges.length === 0 ? (
          <EmptyState message="No additional charges have been recorded for this stay." />
        ) : (
          <Table
            columns={[
              {
                key: "description",
                header: "Charge",
                render: (charge) => (
                  <div>
                    <p className="font-semibold text-(--text-primary)">
                      {charge.description}
                    </p>
                    <p className="mt-1 text-xs text-(--text-muted)">
                      {charge.charge_type}
                      {charge.charge_date
                        ? ` · ${date(charge.charge_date)}`
                        : ""}
                    </p>
                    {charge.notes && (
                      <p className="mt-1 max-w-64 text-xs text-(--text-secondary)">
                        {charge.notes}
                      </p>
                    )}
                  </div>
                ),
              },
              {
                key: "quantity",
                header: "Qty",
                align: "right",
                render: (charge) => charge.quantity,
              },
              {
                key: "unit_price",
                header: "Unit price",
                align: "right",
                render: (charge) => money(charge.unit_price),
              },
              {
                key: "total_amount",
                header: "Total",
                align: "right",
                render: (charge) => (
                  <span className="font-semibold tabular-nums">
                    {money(charge.total_amount)}
                  </span>
                ),
              },
              {
                key: "charge_status",
                header: "Status",
                render: (charge) => (
                  <Badge status={charge.charge_status} />
                ),
              },
              {
                key: "actions",
                header: "",
                align: "right",
                nowrap: true,
                render: (charge) =>
                  canManage && charge.charge_status === "Active" ? (
                    <div className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setEditing(charge)}
                        disabled={busy}
                      >
                        <Pencil size={13} />
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => voidCharge(charge)}
                        disabled={busy}
                      >
                        <Ban size={13} />
                        Void
                      </Button>
                    </div>
                  ) : null,
              },
            ]}
            rows={charges}
            keyOf={(charge) => charge.charge_id}
            empty="No additional charges."
          />
        )}

        {!canManage && !booking.invoice && booking.booking_status !== "Cancelled" && (
          <p className="mt-3 text-xs text-(--text-muted)">
            You have read-only access to additional charges.
          </p>
        )}

        {booking.invoice && (
          <p className="hms-detail-warning mt-3 px-3 py-2 text-xs">
            An invoice has already been generated. Additional charges can no longer be changed.
          </p>
        )}
      </Card>

      {creating && (
        <AdditionalChargeForm
          bookingId={booking.booking_id}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            onChanged();
          }}
        />
      )}

      {editing && (
        <AdditionalChargeForm
          bookingId={booking.booking_id}
          charge={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}

      {auditOpen && (
        <Modal
          open
          title="Additional charge audit history"
          onClose={() => setAuditOpen(false)}
          footer={
            <Button
              variant="secondary"
              onClick={() => setAuditOpen(false)}
            >
              Close
            </Button>
          }
        >
          {resource.loading ? (
            <Spinner label="Loading audit history..." />
          ) : resource.error && !resource.data ? (
            <ErrorBanner
              message={resource.error}
              onRetry={resource.reload}
            />
          ) : audit.length === 0 ? (
            <EmptyState message="No additional charge changes have been recorded." />
          ) : (
            <div className="max-h-[65vh] space-y-3 overflow-y-auto">
              {audit.map((entry) => (
                <div
                  key={entry.audit_id}
                  className="rounded-xl border border-(--border) bg-(--surface) p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-(--text-primary)">
                        {entry.action.replace("AdditionalCharge", "")}
                      </p>
                      <p className="mt-1 text-xs text-(--text-secondary)">
                        {entry.changed_by_name || "System"} · {dateTime(entry.created_at)}
                      </p>
                    </div>
                    <Badge status={entry.action} />
                  </div>

                  {entry.reason && (
                    <p className="mt-3 text-xs text-(--text-secondary)">
                      <strong>Reason:</strong> {entry.reason}
                    </p>
                  )}

                  {entry.previous_data && (
                    <div className="mt-3 rounded-lg bg-(--surface-muted) p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-(--text-muted)">
                        Previous values
                      </p>
                      <AuditChargeData data={entry.previous_data} />
                    </div>
                  )}

                  {entry.new_data && (
                    <div className="mt-2 rounded-lg bg-(--surface-muted) p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-(--text-muted)">
                        New values
                      </p>
                      <AuditChargeData data={entry.new_data} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}
    </>
  );
}

function AuditChargeData({ data }) {
  return (
    <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
      <Detail label="Description">
        {data.description || "—"}
      </Detail>
      <Detail label="Type">
        {data.charge_type || "—"}
      </Detail>
      <Detail label="Quantity">
        {data.quantity ?? "—"}
      </Detail>
      <Detail label="Unit price">
        {data.unit_price != null ? money(data.unit_price) : "—"}
      </Detail>
      <Detail label="Total">
        {data.total_amount != null ? money(data.total_amount) : "—"}
      </Detail>
      <Detail label="Status">
        {data.charge_status || "—"}
      </Detail>
    </div>
  );
}

function AdditionalChargeForm({
  bookingId,
  charge = null,
  onClose,
  onSaved,
}) {
  const { run, busy, error } = useMutation();
  const { showToast } = useToast();
  const editing = Boolean(charge);

  const [form, setForm] = useState({
    charge_type: charge?.charge_type || "Custom",
    description: charge?.description || "",
    charge_date: charge?.charge_date
      ? String(charge.charge_date).slice(0, 10)
      : "",
    quantity: charge?.quantity ?? "1",
    unit_price: charge?.unit_price ?? "",
    notes: charge?.notes || "",
    reason: "",
  });

  function set(key, value) {
    setForm((current) => ({
      ...current,
      [key]: value,
    }));
  }

  async function submit(event) {
    event?.preventDefault();

    if (!valid) return;

    const body = {
      charge_type: form.charge_type,
      description: form.description.trim(),
      quantity: form.quantity,
      unit_price: form.unit_price,
      reason: form.reason.trim(),
      ...(form.charge_date
        ? { charge_date: form.charge_date }
        : {}),
      ...(form.notes.trim()
        ? { notes: form.notes.trim() }
        : {}),
    };

    const result = await run((api) =>
      editing
        ? api.put(
          `/bookings/${bookingId}/charges/${charge.charge_id}`,
          body
        )
        : api.post(`/bookings/${bookingId}/charges`, body)
    );

    if (result.ok) {
      showToast({
        title: editing ? "Charge updated" : "Charge added",
        message: editing
          ? "The additional charge has been updated."
          : "The additional charge has been recorded.",
        type: "success",
      });

      onSaved();
    }
  }

  const valid =
    form.description.trim().length > 0 &&
    form.reason.trim().length >= 3 &&
    Number(form.quantity) > 0 &&
    Number(form.unit_price) >= 0 &&
    form.quantity !== "" &&
    form.unit_price !== "";

  return (
    <Modal
      open
      title={editing ? "Edit additional charge" : "Add additional charge"}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={busy || !valid}
          >
            {busy
              ? "Saving..."
              : editing
                ? "Save changes"
                : "Add charge"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <ErrorBanner message={error} />

        <Field label="Charge type" required>
          <Select
            value={form.charge_type}
            onChange={(e) => set("charge_type", e.target.value)}
          >
            {CHARGE_TYPES.map((type) => (
              <option key={type} value={type}>
                {type.replace(/([A-Z])/g, " $1").trim()}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Description" required>
          <Input
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
            maxLength={200}
            placeholder="e.g. Extra bed, late checkout..."
            required
          />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Charge date">
            <Input
              type="date"
              value={form.charge_date}
              onChange={(e) => set("charge_date", e.target.value)}
            />
          </Field>

          <Field label="Quantity" required>
            <Input
              type="number"
              min="0.01"
              step="0.01"
              value={form.quantity}
              onChange={(e) => set("quantity", e.target.value)}
              required
            />
          </Field>

          <Field label="Unit price" required>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={form.unit_price}
              onChange={(e) => set("unit_price", e.target.value)}
              required
            />
          </Field>
        </div>

        <Field label="Notes">
          <Input
            value={form.notes}
            onChange={(e) => set("notes", e.target.value)}
            maxLength={500}
            placeholder="Optional internal note"
          />
        </Field>

        <Field
          label="Reason"
          required
          hint="Required for the audit record."
        >
          <Input
            value={form.reason}
            onChange={(e) => set("reason", e.target.value)}
            minLength={3}
            maxLength={500}
            placeholder="Why is this charge being added or changed?"
            required
          />
        </Field>
      </form>
    </Modal>
  );
}




/**
 * §5 (Refunds)  Reversing a payment.
 *
 * Uses the SAME endpoint and rules that already existed on the server
 * (PATCH /payments/:id/status, Completed -> Refunded): a reason is required,
 * the amount/method/reference/timestamp of the original payment are never
 * touched, and this is the only status change offered here - no partial
 * amount, because the backend does not support one.
 */
function RefundForm({ payment, onClose, onSaved }) {
  const { run, busy, error } = useMutation();
  const { showToast } = useToast();
  const [reason, setReason] = useState("");

  async function submit(event) {
    event?.preventDefault();
    const result = await run((api) => api.patch(`/payments/${payment.payment_id}/status`, {
      payment_status: "Refunded",
      reason: reason.trim(),
    }));
    if (result.ok) {
      showToast({
        title: "Payment Refunded!",
        message: `${money(payment.amount)} has been successfully refunded.`,
        type: "success",
      });

      onSaved();
    }
  }

  return (
    <Modal open title={`Refund payment of ${money(payment.amount)}`} onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="danger" onClick={submit} disabled={busy || !reason.trim()}>
            {busy ? "Refunding..." : `Refund ${money(payment.amount)}`}
          </Button>
        </>
      }>
      <form onSubmit={submit} className="space-y-4">
        <ErrorBanner message={error} />
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <Detail label="Original method">{payment.payment_method}</Detail>
          <Detail label="Reference">{payment.transaction_id || "—"}</Detail>
        </div>
        <Field label="Reason" required hint="Required - refunds are audited.">
          <Input value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Guest cancelled after payment" required />
        </Field>
        <p className="hms-detail-warning px-3 py-3 text-xs leading-5">
          This refunds the full amount. Partial refunds are not supported -
          record a new payment for any difference instead.
        </p>
        <button type="submit" className="hidden" aria-hidden />
      </form>
    </Modal>
  );
}

/**
 * §29  Taking a payment.
 *
 * The amount defaults to the outstanding balance and is capped at it. The
 * SERVER enforces that cap - this is only so the receptionist does not have to
 * discover the rule by being refused.
 */
function PaymentForm({ booking, onClose, onSaved }) {
  const { run, busy, error } = useMutation();

  const { showToast } = useToast();

  const [form, setForm] = useState({
    amount: booking.balance,
    payment_method: "Cash",
    transaction_id: "",
  });

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(event) {
    event?.preventDefault();
    const result = await run((api) => api.post("/payments", {
      booking_id: booking.booking_id,
      amount: form.amount,
      payment_method: form.payment_method,
      transaction_id: form.transaction_id || undefined,
    }));
    if (result.ok) {
      showToast({
        title: "Payment Recorded!",
        message: `${money(form.amount)} payment has been successfully recorded.`,
        type: "success",
      });

      onSaved();
    }
  }

  const over = Number(form.amount) > Number(booking.balance);

  return (
    <Modal open title="Take a payment" onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy || over || !(Number(form.amount) > 0)}>
            {busy ? "Recording..." : `Record ${money(form.amount)}`}
          </Button>
        </>
      }>
      <form onSubmit={submit} className="space-y-4">
        <ErrorBanner message={error} />

        <div className="hms-detail-brand p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-(--text-secondary)">
            Outstanding balance
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-(--text-primary)">
            {money(booking.balance)}
          </p>
        </div>

        <Field label="Amount" required
          error={over ? `More than the ${money(booking.balance)} outstanding.` : undefined}>
          <Input type="number" min="0.01" step="0.01" max={booking.balance}
            value={form.amount} onChange={set("amount")} required />
        </Field>

        <Field label="Method" required>
          <Select value={form.payment_method} onChange={set("payment_method")}>
            {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
          </Select>
        </Field>

        <Field label="Reference" hint="Card slip, UPI reference - anything that ties this to the money.">
          <Input value={form.transaction_id} onChange={set("transaction_id")} maxLength={100} />
        </Field>

        <button type="submit" className="hidden" aria-hidden />
      </form>
    </Modal>
  );
}

/**
 * §30  Raising the invoice.
 *
 * The preview comes from GET /invoices/preview - the SAME code path that
 * generates the real invoice, so what the guest is quoted and what they are
 * billed cannot differ. React does not recompute any of it.
 */
function InvoiceForm({ booking, onClose, onSaved }) {
  const [discount, setDiscount] = useState("0");
  const [gstPercent, setGstPercent] = useState("");
  const { run, busy, error } = useMutation();

  const { showToast } = useToast();

  const params = new URLSearchParams({ discount: discount || "0" });
  if (gstPercent !== "") params.set("gst_percent", gstPercent);
  const preview = useResource(`/invoices/preview/${booking.booking_id}?${params}`);

  async function submit() {
    const body = { discount: discount || "0" };

    if (gstPercent !== "") body.gst_percent = Number(gstPercent);

    const result = await run((api) =>
      api.post(`/invoices/${booking.booking_id}`, body)
    );

    if (result.ok) {
      showToast({
        title: "Invoice Generated!",
        message: "The invoice has been successfully created.",
        type: "success",
      });

      onSaved();
    }
  }

  const p = preview.data;

  return (
    <Modal open title="Raise the invoice" onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={busy || preview.loading || !p}>
            {busy ? "Raising..." : "Raise invoice"}
          </Button>
        </>
      }>
      <div className="space-y-4">
        <ErrorBanner message={error} />
        <ErrorBanner message={preview.error} onRetry={preview.reload} />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="GST %" hint="Leave blank to use the configured default.">
            <Input type="number" min="0" max="50" value={gstPercent}
              onChange={(e) => setGstPercent(e.target.value)} placeholder="default" />
          </Field>
          <Field label="Discount">
            <Input type="number" min="0" step="0.01" value={discount}
              onChange={(e) => setDiscount(e.target.value)} />
          </Field>
        </div>

        {preview.loading ? (
          <div className="flex min-h-40 items-center justify-center rounded-xl bg-slate-50">
            <Spinner label="Calculating..." />
          </div>
        ) : p ? (
          <Card title="What the guest will be billed">
            <Detail label={`Room · ${p.nights} night${p.nights === 1 ? "" : "s"}`}>
              {money(p.room_charge)}
            </Detail>
            <Detail label="Food / Room service">
              {money(p.food_total)}
            </Detail>
            <Detail label="Additional charges">
              {money(p.additional_charge ?? "0")}
            </Detail>
            <div className="my-3 border-t border-dashed border-slate-200" />
            <Detail label="Subtotal">{money(p.subtotal)}</Detail>
            <Detail label={`GST at ${p.gst_percent}%`}>{money(p.gst)}</Detail>
            {Number(p.discount) > 0 && (
              <Detail label="Discount">− {money(p.discount)}</Detail>
            )}
            <div className="hms-detail-brand mt-3 px-4 py-3">
              <Detail label="Grand total">
                {money(p.grand_total)}
              </Detail>
            </div>
            <p className="mt-3 text-xs leading-5 text-slate-500">
              Calculated by the server in exact decimal. Once raised, the
              invoice is the bill - later charges will not change it.
            </p>
          </Card>
        ) : (
          <EmptyState message="Could not calculate the bill." />
        )}
      </div>
    </Modal>
  );
}
