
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
import { useMemo, useState } from "react";
import { useResource, useMutation } from "../hooks/useResource.js";
import { useAuth } from "../context/useAuth.js";
import { dateTime, money } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import {
  Badge, Button, Card, Detail, Field, Input, Modal, PageHeader, Select, Table,
} from "../components/ui.jsx";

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

  const columns = [
    { key: "order_id", header: "Order", nowrap: true,
      render: (o) => (
        <span className="font-semibold text-brand-700">#{o.order_id}</span>
      ) },
    {
      key: "room_number", header: "Room", nowrap: true,
      render: (o) => (
        <span>
          <span className="font-semibold text-slate-900">Room {o.room_number}</span>
          <span className="block text-xs text-slate-500">{o.guest_name}</span>
        </span>
      ),
    },
    {
      key: "order_time", header: "Ordered", nowrap: true,
      render: (o) => (
        <span className="text-sm text-slate-600">{dateTime(o.order_time)}</span>
      ),
    },
    { key: "item_count", header: "Items", align: "right",
      render: (o) => (
        <span className="font-medium text-slate-700">{o.item_count}</span>
      ) },
    {
      key: "total_amount", header: "Total", align: "right",
      render: (o) => (
        <span className="font-semibold tabular-nums text-slate-900">
          {money(o.total_amount)}
        </span>
      ),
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
            <StatusButtons order={o} onDone={orders.reload} />
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Restaurant"
        subtitle="Manage room-service orders and charge them directly to guest stays."
      >
        {canOrder && (
          <Button onClick={() => setCreating(true)}>
            <span className="flex items-center gap-2">
              <span className="text-lg leading-none">+</span>
              New order
            </span>
          </Button>
        )}
      </PageHeader>

      <Card
        title="Room-service orders"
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
        <ErrorBanner message={orders.error} onRetry={orders.reload} />

        {orders.loading ? (
          <Spinner label="Loading orders..." />
        ) : (
          <Table
            columns={columns}
            rows={orders.data ?? []}
            keyOf={(o) => o.order_id}
            empty={status ? `No ${status} orders.` : "No orders yet."}
          />
        )}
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
    if (result.ok) onDone();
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
        <section className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Guest & room
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Select a checked-in guest to charge this order to their stay.
            </p>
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
            <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Nobody is checked in, so there is no stay to charge.
            </p>
          )}
        </section>

        {/* ---- pick a dish from the menu ---- */}
        <section className="rounded-xl border border-slate-200 p-4">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Add dishes
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Choose from active and available menu items. Prices are read-only.
            </p>
          </div>

          {menu.loading ? (
            <Spinner label="Loading the menu..." />
          ) : noMenu ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-800">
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
                      <option
                        key={i.menu_item_id}
                        value={i.menu_item_id}
                      >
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
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-brand-50 px-3 py-2">
              <span className="text-sm font-medium text-brand-900">
                {selected.name}
              </span>
              <span className="text-sm font-semibold text-brand-700">
                {money(selected.price)} each
              </span>
            </div>
          )}
        </section>

        {/* ---- the cart ---- */}
        <section className="rounded-xl border border-slate-200 p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Order items
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Review the selected dishes before sending to the kitchen.
              </p>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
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
                      <span className="font-medium text-slate-900">
                        {l.name}
                      </span>
                      {l.category_name && (
                        <span className="block text-xs text-slate-500">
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
                  render: (l) =>
                    money(Number(l.price) * l.quantity),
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
                      ✕
                    </Button>
                  ),
                },
              ]}
              rows={cart}
              keyOf={(l) => l.menu_item_id}
              empty="Nothing added yet."
            />
          ) : (
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center">
              <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-white text-xl text-slate-400 shadow-sm">
                +
              </div>
              <p className="text-sm font-medium text-slate-700">
                Your order is empty
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Select a dish from the menu above to get started.
              </p>
            </div>
          )}
        </section>

        {/* Estimated total */}
        <section className="rounded-xl border border-brand-200 bg-brand-50/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">
                Estimated total
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Final amount is calculated by the server using menu prices.
              </p>
            </div>
            <p className="text-2xl font-bold tabular-nums text-brand-800">
              {money(estimate)}
            </p>
          </div>
          <p className="mt-3 border-t border-brand-200 pt-3 text-xs leading-relaxed text-slate-600">
            The server recalculates this from the menu's prices - that figure is
            the one that reaches the bill.
          </p>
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
      title={`Order #${order.order_id}`}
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
          <Card title="Order information">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Detail label="Room">{d.room_number}</Detail>
              <Detail label="Guest">{d.guest_name}</Detail>
              <Detail label="Placed">{dateTime(d.order_time)}</Detail>
              <Detail label="Status">
                <Badge status={d.status} />
              </Detail>
            </div>
          </Card>

          <Card title="Order items">
            {/*
              * Dish, category and unit price here are the values STAMPED on the
              * line when the order was placed - not a live menu lookup. Change a
              * price on the menu tomorrow and this order still shows what the
              * guest was actually charged.
              */}
            <Table
              columns={[
                {
                  key: "food_name",
                  header: "Dish",
                  render: (i) => (
                    <span>
                      <span className="font-medium text-slate-900">
                        {i.food_name}
                      </span>
                      {i.category_name && (
                        <span className="block text-xs text-slate-500">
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

            <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4">
              <span className="text-sm font-semibold text-slate-700">
                Order total
              </span>
              <span className="text-xl font-bold tabular-nums text-slate-900">
                {money(d.total_amount)}
              </span>
            </div>
          </Card>
        </div>
      )}
    </Modal>
  );
}
