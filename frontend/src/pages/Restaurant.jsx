
/**
 * §26 Restaurant / room service.
 *
 * Since the menu feature, an order is built from the MENU, not typed by hand.
 * The person picks a dish and a quantity; the price is the menu's price, shown
 * for reference and never editable. What the form sends is only the lines -
 * { menu_item_id, quantity } - and the server reads the authoritative price,
 * stamps it, and sums the total. A client that sends its own price is a client
 * that can send the wrong one, so it does not get to send one at all.
 *
 * The running figure while you build the cart is labelled an estimate, because
 * the figure that reaches the bill is the one Postgres computes.
 */
import { useMemo, useState, useEffect, useRef } from "react";
import { useResource, useMutation } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { dateTime, money } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import {
  Badge, Button, Card, Detail, Field, Input, Modal, Select, Table,
} from "../components/ui.jsx";

import {
  Utensils,
  ClipboardList,
  ConciergeBell,
  ShoppingBasket,
  ReceiptText,
  ChefHat,
  Trash2,
} from "lucide-react";

const NEXT = {
  Pending: ["Preparing", "Cancelled"],
  Preparing: ["Served", "Cancelled"],
  Served: [], Cancelled: [],
};

export default function Restaurant() {
  const { role } = useAuth();
  const canOrder = ["Admin", "Manager", "Restaurant", "Receptionist"].includes(role);
  const canCook = ["Admin", "Manager", "Restaurant"].includes(role);

  const [status, setStatus] = useState("");
  const orders = useResource(`/food-orders${status ? `?status=${status}` : ""}`);

  const [creating, setCreating] = useState(false);
  const [viewing, setViewing] = useState(null);

  const [notice, setNotice] = useState("");

  const columns = [
    {
      key: "order_id", header: "Order", nowrap: true,

      render: (o) => (
        <span className="inline-flex items-center rounded-lg bg-brand-50 px-2.5 py-1.5 text-xs font-bold tracking-wide text-brand-700">
          ORD-{String(o.display_order_number).padStart(3, "0")}
        </span>
      )

    },
    {
      key: "room_number", header: "Room", nowrap: true,

      render: (o) => (
        <div className="min-w-0">
          <p className="font-semibold text-(--text-primary)">
            Room {o.room_number}
          </p>
          <p className="mt-0.5 max-w-44 truncate text-xs text-(--text-secondary)">
            {o.guest_name}
          </p>
        </div>
      )

    },
    {
      key: "order_time", header: "Ordered", nowrap: true,

      render: (o) => (
        <span className="whitespace-nowrap text-sm text-(--text-secondary)">
          {dateTime(o.order_time)}
        </span>
      )

    },
    {
      key: "item_count", header: "Items", align: "right",

      render: (o) => (
        <span className="inline-flex min-w-8 items-center justify-center rounded-lg bg-(--surface-muted) px-2.5 py-1.5 text-sm font-semibold tabular-nums text-(--text-primary)">
          {o.item_count}
        </span>
      )

    },
    {
      key: "total_amount", header: "Total", align: "right",

      render: (o) => (
        <span className="whitespace-nowrap text-sm font-bold tabular-nums text-(--text-primary)">
          {money(o.total_amount)}
        </span>
      )

    },
    {
      key: "status", header: "Status", nowrap: true,
      render: (o) => <Badge status={o.status} />,
    },
    {
      key: "actions", header: "", align: "right", nowrap: true,
      render: (o) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" onClick={() => setViewing(o)}>
            Open
          </Button>
          {canCook && NEXT[o.status]?.length > 0 && (
            <StatusButtons
              order={o}
              onDone={(message) => {
                setNotice(message);
                orders.reload();
              }}
            />
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">

      <div className="relative overflow-hidden rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-(--shadow-card) sm:p-6">
        <div
          className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full blur-3xl"
          style={{
            background: "var(--hotel-accent)",
            opacity: 0.16,
          }}
        />

        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-4">
            <div
              className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl ring-1"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-accent) 14%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor:
                  "color-mix(in srgb, var(--hotel-accent) 28%, var(--border))",
              }}
            >
              <Utensils size={23} />
            </div>

            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-700">
                Food & beverage
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-(--text-primary) sm:text-3xl">
                Restaurant
              </h1>
              <p className="mt-1 max-w-xl text-sm leading-6 text-(--text-secondary)">
                Manage room-service orders and charge them directly to guest stays.
              </p>
            </div>
          </div>

          {canOrder && (
            <Button onClick={() => setCreating(true)}>
              <span className="flex items-center gap-2">
                <span className="text-lg leading-none">+</span>
                New order
              </span>
            </Button>
          )}
        </div>
      </div>

      {notice && (
        <Notice
          message={notice}
          onClear={() => setNotice("")}
        />
      )}


      <Card
        title={
          <div className="flex items-center gap-3">
            <div
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl ring-1"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor:
                  "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
              }}
            >
              <ClipboardList size={20} />
            </div>

            <div>
              <h2 className="text-base font-semibold text-(--text-primary)">
                Room-service orders
              </h2>
              <p className="mt-0.5 text-xs font-normal text-(--text-secondary)">
                Track orders and manage kitchen progress
              </p>
            </div>
          </div>
        }
        actions={
          <div className="w-40">
            <Select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full"
            >
              <option value="">Every status</option>
              <option>Pending</option>
              <option>Preparing</option>
              <option>Served</option>
              <option>Cancelled</option>
            </Select>
          </div>
        }
      >
        <div className="space-y-4">
          <ErrorBanner message={orders.error} onRetry={orders.reload} />

          {orders.loading ? (
            <Spinner label="Loading orders..." />
          ) : (
            <Table
              columns={columns}
              rows={orders.data ?? []}
              keyOf={(o) => o.display_order_number}
              empty={status ? `No ${status} orders.` : "No orders yet."}
            />
          )}
        </div>
      </Card>


      {creating && (
        <OrderForm
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            orders.reload();
          }}
        />
      )}

      {viewing && (
        <OrderDetail
          order={viewing}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  );
}

function StatusButtons({ order, onDone }) {
  const { run, busy } = useMutation();
  const next = NEXT[order.status] ?? [];

  async function move(status) {
    const result = await run((api) =>
      api.patch(`/food-orders/${order.order_id}/status`, { status })
    );

    if (result.ok) {
      const orderNumber = String(order.display_order_number).padStart(3, "0");

      onDone(
        `Order ORD-${orderNumber} status updated to ${status}.`
      );
    }
  }

  return next.map((s) => (
    <Button
      key={s}
      size="sm"
      variant={s === "Cancelled" ? "danger" : "secondary"}
      disabled={busy}
      onClick={() => move(s)}
    >
      {s}
    </Button>
  ));
}

function OrderForm({ onClose, onSaved }) {
  const { run, busy, error } = useMutation();

  /**
   * Only a CheckedIn booking can be charged for room service - the guest has
   * to actually be in the building. Filtering here means the dropdown never
   * offers a booking the server will refuse.
   */
  const bookings = useResource("/bookings?status=CheckedIn&limit=100");

  /**
   * The menu the guest can actually order from: active AND available. The
   * server enforces the same two flags when the order lands, so an item that
   * slips out of availability between load and submit is refused there, not
   * silently charged.
   */
  const menu = useResource("/menu/items?active=true&available=true");

  const [bookingId, setBookingId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [pick, setPick] = useState("");        // menu_item_id currently selected
  const [qty, setQty] = useState(1);
  const [cart, setCart] = useState([]);         // [{ menu_item_id, name, price, category_name, quantity }]

  const menuItems = useMemo(() => menu.data ?? [], [menu.data]);

  // The category dropdown is built from whatever categories the live menu has.
  const categories = useMemo(() => {
    const seen = new Map();
    for (const i of menuItems) {
      if (!seen.has(i.category_id)) {
        seen.set(i.category_id, i.category_name);
      }
    }
    return [...seen.entries()].map(([id, name]) => ({ id, name }));
  }, [menuItems]);

  const visibleItems = categoryId
    ? menuItems.filter((i) => String(i.category_id) === String(categoryId))
    : menuItems;

  const selected = menuItems.find(
    (i) => String(i.menu_item_id) === String(pick)
  );

  function addToCart() {
    if (!selected) return;

    const quantity = Number(qty);
    if (!Number.isInteger(quantity) || quantity <= 0) return;

    setCart((list) => {
      // Same dish again just adds to the quantity already in the cart.
      const at = list.findIndex(
        (l) => l.menu_item_id === selected.menu_item_id
      );

      if (at >= 0) {
        const next = [...list];
        next[at] = {
          ...next[at],
          quantity: next[at].quantity + quantity,
        };
        return next;
      }

      return [
        ...list,
        {
          menu_item_id: selected.menu_item_id,
          name: selected.name,
          price: selected.price,
          category_name: selected.category_name,
          quantity,
        },
      ];
    });

    setPick("");
    setQty(1);
  }

  const removeLine = (id) =>
    setCart((l) => l.filter((x) => x.menu_item_id !== id));

  const estimate = cart.reduce(
    (sum, l) => sum + Number(l.price) * l.quantity,
    0
  );

  const valid = bookingId && cart.length > 0;
  const noMenu = !menu.loading && menuItems.length === 0;

  async function submit(event) {
    event?.preventDefault();

    // Only the lines are sent, and each line is only an id and a quantity.
    // No price, no name, no total - the server owns every rupee.
    const result = await run((api) =>
      api.post("/food-orders", {
        booking_id: Number(bookingId),
        items: cart.map((l) => ({
          menu_item_id: l.menu_item_id,
          quantity: l.quantity,
        })),
      })
    );

    if (result.ok) onSaved();
  }

  return (

    <Modal
      open
      wide
      title="New room-service order"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy || !valid}>
            {busy ? "Sending..." : "Send to kitchen"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <ErrorBanner message={error} />

        {/* Guest and room selection */}
        <section className="rounded-2xl border border-(--border) bg-(--surface-muted) p-4 sm:p-5">
          <div className="mb-4 flex items-start gap-3">
            <div
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl ring-1"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor:
                  "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
              }}
            >
              <ConciergeBell size={20} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-(--text-primary)">
                Guest & room
              </h3>
              <p className="mt-1 text-xs leading-5 text-(--text-secondary)">
                Select a checked-in guest to charge this order to their stay.
              </p>
            </div>
          </div>

          <Field
            label="Charge to"
            required
            hint="Only guests who are currently checked in can be charged."
          >
            <Select
              value={bookingId}
              onChange={(e) => setBookingId(e.target.value)}
              required
            >
              <option value="">Choose a room...</option>
              {(bookings.data?.data ?? []).map((b) => (
                <option key={b.booking_id} value={b.booking_id}>
                  Room {b.room_number} — {b.guest_name}
                </option>
              ))}
            </Select>
          </Field>

          {bookings.loading && (
            <div className="mt-3">
              <Spinner label="Loading checked-in guests..." />
            </div>
          )}

          {bookings.data?.data?.length === 0 && (
            <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-xs leading-5 text-amber-800">
              Nobody is checked in, so there is no stay to charge.
            </p>
          )}
        </section>

        {/* Menu selection */}
        <section className="rounded-2xl border border-(--border) bg-(--surface) p-4 sm:p-5">
          <div className="mb-4 flex items-start gap-3">
            <div
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl ring-1"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                color: "var(--hotel-primary)",
                borderColor:
                  "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
              }}
            >
              <ChefHat size={20} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-(--text-primary)">
                Add dishes
              </h3>
              <p className="mt-1 text-xs leading-5 text-(--text-secondary)">
                Choose from active and available menu items. Prices are read-only.
              </p>
            </div>
          </div>

          {menu.loading ? (
            <Spinner label="Loading the menu..." />
          ) : noMenu ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-800">
              Nothing on the menu is available to order right now.
            </p>
          ) : (
            <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-12">
              <div className="md:col-span-4">
                <Field label="Category">
                  <Select
                    value={categoryId}
                    onChange={(e) => {
                      setCategoryId(e.target.value);
                      setPick("");
                    }}
                  >
                    <option value="">All categories</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <div className="md:col-span-5">
                <Field label="Dish">
                  <Select
                    value={pick}
                    onChange={(e) => setPick(e.target.value)}
                  >
                    <option value="">Choose a dish...</option>
                    {visibleItems.map((i) => (
                      <option key={i.menu_item_id} value={i.menu_item_id}>
                        {i.name} — {money(i.price)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <div className="md:col-span-2">
                <Field label="Quantity">
                  <Input
                    type="number"
                    min="1"
                    max="99"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                  />
                </Field>
              </div>

              <div className="md:col-span-1">
                <Button
                  size="sm"
                  variant="secondary"
                  block
                  onClick={addToCart}
                  disabled={!selected || Number(qty) <= 0}
                >
                  Add
                </Button>
              </div>
            </div>
          )}

          {selected && (
            <div
              className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
              style={{
                borderColor:
                  "color-mix(in srgb, var(--hotel-accent) 30%, var(--border))",
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-accent) 9%, var(--surface))",
              }}
            >
              <div>
                <p
                  className="text-xs font-semibold"
                  style={{ color: "var(--hotel-primary)" }}
                >
                  Selected dish
                </p>

                <p className="mt-1 text-sm font-semibold text-(--text-primary)">
                  {selected.name}
                </p>
              </div>

              <p className="text-sm font-bold tabular-nums text-brand-700">
                {money(selected.price)} each
              </p>
            </div>
          )}
        </section>

        {/* Cart */}
        <section className="rounded-2xl border border-(--border) bg-(--surface) p-4 sm:p-5">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl ring-1"
                style={{
                  backgroundColor:
                    "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                  color: "var(--hotel-primary)",
                  borderColor:
                    "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
                }}
              >
                <ShoppingBasket size={20} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-(--text-primary)">
                  Order items
                </h3>
                <p className="mt-1 text-xs leading-5 text-(--text-secondary)">
                  Review the selected dishes before sending to the kitchen.
                </p>
              </div>
            </div>

            <span className="shrink-0 rounded-full border border-(--border) bg-(--surface-muted) px-3 py-1.5 text-xs font-semibold tabular-nums text-(--text-secondary)">
              {cart.length} {cart.length === 1 ? "item" : "items"}
            </span>
          </div>

          {cart.length > 0 ? (
            <Table
              columns={[
                {
                  key: "name",
                  header: "Dish",
                  render: (l) => (
                    <span>
                      <span className="font-medium text-(--text-primary)">
                        {l.name}
                      </span>
                      {l.category_name && (
                        <span className="block text-xs text-(--text-secondary)">
                          {l.category_name}
                        </span>
                      )}
                    </span>
                  ),
                },
                {
                  key: "price",
                  header: "Price",
                  align: "right",
                  render: (l) => money(l.price),
                },
                {
                  key: "quantity",
                  header: "Qty",
                  align: "right",
                },
                {
                  key: "line",
                  header: "Line total",
                  align: "right",
                  render: (l) => money(Number(l.price) * l.quantity),
                },
                {
                  key: "x",
                  header: "",
                  align: "right",
                  nowrap: true,
                  render: (l) => (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => removeLine(l.menu_item_id)}
                      aria-label="Remove line"
                    >
                      <Trash2 size={16} />
                    </Button>
                  ),
                },
              ]}
              rows={cart}
              keyOf={(l) => l.menu_item_id}
              empty="Nothing added yet."
            />
          ) : (
            <div className="rounded-xl border border-dashed border-(--border-strong) bg-(--surface-muted) px-4 py-10 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-(--surface) text-2xl shadow-sm">
                🛒
              </div>
              <p className="text-sm font-semibold text-(--text-primary)">
                Your order is empty
              </p>
              <p className="mt-1 text-xs text-(--text-secondary)">
                Select a dish from the menu above to get started.
              </p>
            </div>
          )}
        </section>

        {/* Estimated total */}
        <section
          className="relative overflow-hidden rounded-2xl border p-4 shadow-sm sm:p-5"
          style={{
            borderColor:
              "color-mix(in srgb, var(--hotel-accent) 32%, var(--border))",
            backgroundColor:
              "color-mix(in srgb, var(--hotel-accent) 9%, var(--surface))",
          }}
        >
          <div
            className="pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full blur-3xl"
            style={{
              background: "var(--hotel-accent)",
              opacity: 0.18,
            }}
          />

          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div>
              <p
                className="text-xs font-bold uppercase tracking-[0.14em]"
                style={{ color: "var(--hotel-primary)" }}
              >
                Estimated total
              </p>

              <p className="mt-1.5 text-xs leading-5 text-(--text-secondary)">
                Final amount is calculated by the server using menu prices.
              </p>
            </div>

            <p className="text-2xl font-bold tabular-nums tracking-tight text-brand-700 sm:text-3xl">
              {money(estimate)}
            </p>
          </div>

          <div
            className="relative mt-4 border-t pt-3"
            style={{
              borderColor:
                "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
            }}
          >
            <p className="text-xs leading-5 text-(--text-secondary)">
              The server recalculates this from the menu's prices - that figure is
              the one that reaches the bill.
            </p>
          </div>
        </section>

        <button type="submit" className="hidden" aria-hidden />
      </form>
    </Modal>

  );
}

function OrderDetail({ order, onClose }) {
  const detail = useResource(`/food-orders/${order.order_id}`);
  const d = detail.data;

  return (

    <Modal
      open
      title={`Order ORD-${String(order.display_order_number).padStart(3, "0")}`}
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {detail.loading ? (
        <Spinner label="Loading order..." />
      ) : !d ? (
        <ErrorBanner message={detail.error} onRetry={detail.reload} />
      ) : (
        <div className="space-y-4">

          {/* Order information */}
          <Card
            title={
              <div className="flex items-center gap-3">
                <div
                  className="grid h-9 w-9 place-items-center rounded-xl ring-1"
                  style={{
                    backgroundColor:
                      "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                    color: "var(--hotel-primary)",
                    borderColor:
                      "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
                  }}
                >
                  <ReceiptText size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-(--text-primary)">
                    Order information
                  </h3>
                  <p className="mt-0.5 text-xs font-normal text-(--text-secondary)">
                    Guest and order details
                  </p>
                </div>
              </div>
            }
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-(--border) bg-(--surface-muted) p-3">
                <Detail label="Room">{d.room_number}</Detail>
              </div>

              <div className="rounded-xl border border-(--border) bg-(--surface-muted) p-3">
                <Detail label="Guest">{d.guest_name}</Detail>
              </div>

              <div className="rounded-xl border border-(--border) bg-(--surface-muted) p-3">
                <Detail label="Placed">{dateTime(d.order_time)}</Detail>
              </div>

              <div className="rounded-xl border border-(--border) bg-(--surface-muted) p-3">
                <Detail label="Status">
                  <Badge status={d.status} />
                </Detail>
              </div>
            </div>
          </Card>

          {/* Order items */}
          <Card
            title={
              <div className="flex items-center gap-3">
                <div
                  className="grid h-9 w-9 place-items-center rounded-xl ring-1"
                  style={{
                    backgroundColor:
                      "color-mix(in srgb, var(--hotel-accent) 12%, var(--surface))",
                    color: "var(--hotel-primary)",
                    borderColor:
                      "color-mix(in srgb, var(--hotel-accent) 25%, var(--border))",
                  }}
                >
                  <Utensils size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-(--text-primary)">
                    Order items
                  </h3>
                  <p className="mt-0.5 text-xs font-normal text-(--text-secondary)">
                    Items and prices recorded when ordered
                  </p>
                </div>
              </div>
            }
          >
            {/*
          Dish, category and unit price are the values stamped when
          the order was placed, not a live menu lookup.
        */}
            <Table
              columns={[
                {
                  key: "food_name",
                  header: "Dish",
                  render: (i) => (
                    <span>
                      <span className="font-medium text-(--text-primary)">
                        {i.food_name}
                      </span>
                      {i.category_name && (
                        <span className="block text-xs text-(--text-secondary)">
                          {i.category_name}
                        </span>
                      )}
                    </span>
                  ),
                },
                {
                  key: "quantity",
                  header: "Qty",
                  align: "right",
                },
                {
                  key: "unit_price",
                  header: "Unit price",
                  align: "right",
                  render: (i) => money(i.unit_price),
                },
                {
                  key: "line_total",
                  header: "Line",
                  align: "right",
                  render: (i) => money(i.line_total),
                },
              ]}
              rows={d.items ?? []}
              keyOf={(i) => i.item_id}
              empty="No items."
            />

            {/* Server-generated order total */}
            <div
              className="mt-5 rounded-xl border p-4"
              style={{
                borderColor:
                  "color-mix(in srgb, var(--hotel-accent) 32%, var(--border))",
                backgroundColor:
                  "color-mix(in srgb, var(--hotel-accent) 9%, var(--surface))",
              }}
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p
                    className="text-xs font-semibold uppercase tracking-wide"
                    style={{ color: "var(--hotel-primary)" }}
                  >
                    Order total
                  </p>

                  <p className="mt-1 text-xs text-(--text-secondary)">
                    Final amount recorded for this order
                  </p>
                </div>

                <p className="text-xl font-bold tabular-nums text-brand-700 sm:text-2xl">
                  {money(d.total_amount)}
                </p>
              </div>
            </div>
          </Card>
        </div>
      )}
    </Modal>

  );
}

function Notice({ message, onClear }) {
  const ref = useRef(null);

  useEffect(() => {
    ref.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });

    const timer = setTimeout(onClear, 4000);

    return () => clearTimeout(timer);
  }, [message, onClear]);

  return (
    <div
      ref={ref}
      role="status"
      className="
        scroll-mt-24 flex items-start justify-between gap-3
        rounded-xl border border-emerald-200 bg-emerald-50
        px-4 py-3 text-sm text-emerald-800 shadow-sm
      "
    >
      <div className="flex items-start gap-2">
        <span className="
          mt-0.5 flex h-5 w-5 shrink-0 items-center
          justify-center rounded-full bg-emerald-100
          text-xs font-bold text-emerald-700
        ">
          ✓
        </span>

        <span className="leading-5">{message}</span>
      </div>

      <button
        type="button"
        onClick={onClear}
        className="
          shrink-0 rounded-md p-1 text-emerald-600
          transition hover:bg-emerald-100 hover:text-emerald-900
        "
        aria-label="Dismiss"
      >
        ✕
      </button>
    </div>
  );
}