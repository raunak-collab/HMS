
/**
 * Menu management: the categories the kitchen offers, and the items within
 * them, with the price the guest is charged.
 *
 * TWO INDEPENDENT FLAGS, because they answer two different questions:
 *
 *  - is_active  — does this exist on the menu at all? A retired item stays in
 *    the database (old orders still point at it) but drops off the orderable
 *    menu entirely.
 *  - is_available — can it be ordered RIGHT NOW? This is the "we're out of
 *    paneer today" switch: the item is still on the menu, just greyed out.
 *
 * Changing a price here changes it for FUTURE orders only. Orders already
 * placed carry a stamped copy of what they were charged and are never touched -
 * that is enforced by the server and proven by test-menu.js.
 *
 * WHO CAN BE HERE: Admin, Manager and Restaurant. Reception and Housekeeping
 * can see the menu on the Restaurant screen but cannot manage it - repricing
 * the kitchen is not something a booking or a cleaning task should unlock. The
 * sidebar already hides this page from them; the server's requireRole() is what
 * actually holds, and this screen never pretends otherwise.
 */
import { useState, useEffect } from "react";
import { useResource, useMutation } from "../hooks/useResource.js";
import { money } from "../lib/format.js";
import Spinner from "../components/Spinner.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import {
  Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Table, Textarea,
} from "../components/ui.jsx";
import { useRef } from "react";

export default function Menu() {
  const [tab, setTab] = useState("items");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Menu Management"
        subtitle="Manage food categories, menu items and their pricing."
      >
        <div className="inline-flex w-full items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm sm:w-auto">
          <TabButton
            active={tab === "items"}
            onClick={() => setTab("items")}
          >
            <span className="flex items-center gap-2">
              <span>Items</span>
            </span>
          </TabButton>

          <TabButton
            active={tab === "categories"}
            onClick={() => setTab("categories")}
          >
            Categories
          </TabButton>
        </div>
      </PageHeader>

      {tab === "items" ? <Items /> : <Categories />}
    </div>
  );
}

function TabButton({ active, children, ...props }) {
  return (
    <button
      type="button"
      className={`flex-1 rounded-lg px-4 py-2 text-sm font-semibold transition-all sm:flex-none ${
        active
          ? "bg-brand-600 text-white shadow-sm"
          : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"
      }`}
      {...props}
    >
      {children}
    </button>
  );
}

/* ============================================================ categories */

function Categories() {
  // active=false is NOT passed, so the management view sees retired ones too.
  const categories = useResource("/menu/categories");
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState("");
  const { run } = useMutation();

  async function toggle(category) {
    const result = await run((api) =>
      api.patch(`/menu/categories/${category.category_id}/status`, {
        is_active: !category.is_active,
      })
    );

    if (result.ok) {
      setNotice(
        category.is_active
          ? `"${category.name}" retired — its items are no longer orderable.`
          : `"${category.name}" is back on the menu.`
      );
      categories.reload();
    } else {
      setNotice(result.message);
    }
  }

  const columns = [
    {
      key: "display_order",
      header: "#",
      align: "right",
      nowrap: true,
      render: (c) => (
        <span className="font-medium tabular-nums text-slate-500">
          {c.display_order}
        </span>
      ),
    },
    {
      key: "name",
      header: "Category",
      render: (c) => (
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-sm font-bold text-brand-700">
            {c.name?.charAt(0)?.toUpperCase() || "C"}
          </div>

          <div className="min-w-0">
            <p className="font-semibold text-slate-900">{c.name}</p>
            {c.description && (
              <p className="mt-0.5 max-w-xs truncate text-xs text-slate-500">
                {c.description}
              </p>
            )}
          </div>
        </div>
      ),
    },
    {
      key: "item_count",
      header: "Items",
      align: "right",
      render: (c) => (
        <span className="inline-flex min-w-8 justify-center rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
          {Number(c.item_count)}
        </span>
      ),
    },
    {
      key: "is_active",
      header: "Status",
      nowrap: true,
      render: (c) => (
        <Badge status={c.is_active ? "Active" : "Inactive"} />
      ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      nowrap: true,
      render: (c) => (
        <div className="flex justify-end gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setEditing(c)}
          >
            Edit
          </Button>

          <Button
            size="sm"
            variant={c.is_active ? "danger" : "secondary"}
            onClick={() => toggle(c)}
          >
            {c.is_active ? "Retire" : "Restore"}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      {notice && (
        <Notice
          message={notice}
          onClear={() => setNotice("")}
        />
      )}

      <Card
        title="Menu Categories"
        actions={
          <Button onClick={() => setEditing({})}>
            <span className="flex items-center gap-2">
              <span className="text-base">+</span>
              Add category
            </span>
          </Button>
        }
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm text-slate-600">
              Organize your menu into manageable sections.
            </p>
          </div>

          <span className="shrink-0 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">
            {categories.data?.length ?? 0} categories
          </span>
        </div>

        <ErrorBanner
          message={categories.error}
          onRetry={categories.reload}
        />

        {categories.loading ? (
          <div className="flex min-h-48 items-center justify-center">
            <Spinner label="Loading categories..." />
          </div>
        ) : (
          <Table
            columns={columns}
            rows={categories.data ?? []}
            keyOf={(c) => c.category_id}
            empty="No categories yet."
          />
        )}
      </Card>

      {editing && (
        <CategoryForm
          category={editing}
          onClose={() => setEditing(null)}
          onSaved={(name, isNew) => {
            setEditing(null);
            setNotice(`Category "${name}" ${isNew ? "created" : "saved"}.`);
            categories.reload();
          }}
        />
      )}
    </>
  );
}

function CategoryForm({ category, onClose, onSaved }) {
  const isNew = !category.category_id;
  const { run, busy, error } = useMutation();

  const [form, setForm] = useState({
    name: category.name ?? "",
    description: category.description ?? "",
    display_order: category.display_order ?? 0,
  });

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(event) {
    event?.preventDefault();

    const body = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      display_order: Number(form.display_order) || 0,
    };

    const result = await run((api) =>
      isNew
        ? api.post("/menu/categories", body)
        : api.put(`/menu/categories/${category.category_id}`, body)
    );

    if (result.ok) onSaved(body.name, isNew);
  }

  return (
    <Modal
      open
      title={isNew ? "Add a category" : `Edit ${category.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>

          <Button
            onClick={submit}
            disabled={busy || !form.name.trim()}
          >
            {busy ? "Saving..." : isNew ? "Create category" : "Save changes"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <ErrorBanner message={error} />

        <div className="rounded-xl border border-brand-100 bg-brand-50/60 p-4">
          <p className="text-sm font-semibold text-brand-900">
            Category details
          </p>
          <p className="mt-1 text-xs leading-5 text-brand-700">
            Give your category a clear name so kitchen staff and guests can
            easily identify it.
          </p>
        </div>

        <Field label="Category name" required>
          <Input
            value={form.name}
            onChange={set("name")}
            required
            maxLength={60}
            placeholder="Breakfast, Main Course, Beverages..."
          />
        </Field>

        <Field label="Description">
          <Textarea
            value={form.description}
            onChange={set("description")}
            rows={3}
            maxLength={1000}
            placeholder="Briefly describe this category..."
          />
        </Field>

        <Field
          label="Display order"
          hint="Lower numbers appear first on the menu."
        >
          <Input
            type="number"
            min="0"
            max="9999"
            value={form.display_order}
            onChange={set("display_order")}
          />
        </Field>

        <button type="submit" className="hidden" aria-hidden />
      </form>
    </Modal>
  );
}

/* ============================================================ items */

function Items() {
  const [categoryId, setCategoryId] = useState("");
  const categories = useResource("/menu/categories");

  const items = useResource(
    `/menu/items${categoryId ? `?category_id=${categoryId}` : ""}`
  );

  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState("");
  const { run } = useMutation();

  async function patch(request, message, fail) {
    const result = await run(request);

    if (result.ok) {
      setNotice(message);
      items.reload();
    } else {
      setNotice(fail ?? result.message);
    }
  }

  const toggleAvailable = (i) =>
    patch(
      (api) =>
        api.patch(`/menu/items/${i.menu_item_id}/availability`, {
          is_available: !i.is_available,
        }),
      i.is_available
        ? `"${i.name}" marked unavailable.`
        : `"${i.name}" is available again.`
    );

  const toggleActive = (i) =>
    patch(
      (api) =>
        api.patch(`/menu/items/${i.menu_item_id}/status`, {
          is_active: !i.is_active,
        }),
      i.is_active
        ? `"${i.name}" retired from the menu.`
        : `"${i.name}" restored to the menu.`
    );

  const columns = [
    {
      key: "name",
      header: "Menu item",
      render: (i) => (
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold ${
              i.is_active
                ? "bg-brand-50 text-brand-700"
                : "bg-slate-100 text-slate-400"
            }`}
          >
            {i.name?.charAt(0)?.toUpperCase() || "M"}
          </div>

          <div className="min-w-0">
            <p
              className={`font-semibold ${
                i.is_active
                  ? "text-slate-900"
                  : "text-slate-400 line-through"
              }`}
            >
              {i.name}
            </p>

            {i.description && (
              <p className="mt-0.5 max-w-xs truncate text-xs text-slate-500">
                {i.description}
              </p>
            )}
          </div>
        </div>
      ),
    },
    {
      key: "category_name",
      header: "Category",
      nowrap: true,
      render: (i) => (
        <span className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-600">
          {i.category_name}
        </span>
      ),
    },
    {
      key: "price",
      header: "Price",
      align: "right",
      nowrap: true,
      render: (i) => (
        <span className="font-semibold tabular-nums text-slate-900">
          {money(i.price)}
        </span>
      ),
    },
    {
      key: "flags",
      header: "Availability",
      nowrap: true,
      render: (i) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge status={i.is_active ? "Active" : "Inactive"} />

          {i.is_active && (
            <Badge tone={i.is_available ? "green" : "amber"}>
              {i.is_available ? "Available" : "Unavailable"}
            </Badge>
          )}
        </div>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      nowrap: true,
      render: (i) => (
        <div className="flex justify-end gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setEditing(i)}
          >
            Edit
          </Button>

          {i.is_active && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => toggleAvailable(i)}
            >
              {i.is_available ? "Unavailable" : "Available"}
            </Button>
          )}

          <Button
            size="sm"
            variant={i.is_active ? "danger" : "secondary"}
            onClick={() => toggleActive(i)}
          >
            {i.is_active ? "Retire" : "Restore"}
          </Button>
        </div>
      ),
    },
  ];

  const activeCategories = (categories.data ?? []).filter(
    (c) => c.is_active
  );

  return (
    <>
      {notice && (
        <Notice
          message={notice}
          onClear={() => setNotice("")}
        />
      )}

      <Card
        title="Menu Items"
        actions={
          <Button
            onClick={() => setEditing({})}
            disabled={activeCategories.length === 0}
          >
            <span className="flex items-center gap-2">
              <span className="text-base">+</span>
              Add item
            </span>
          </Button>
        }
      >
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm text-slate-600">
              Manage your food and beverage offerings.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="min-w-0 sm:w-52">
              <Select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full"
              >
                <option value="">All categories</option>

                {(categories.data ?? []).map((c) => (
                  <option key={c.category_id} value={c.category_id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </div>

        <ErrorBanner
          message={items.error}
          onRetry={items.reload}
        />

        {items.loading ? (
          <div className="flex min-h-48 items-center justify-center">
            <Spinner label="Loading menu items..." />
          </div>
        ) : (
          <Table
            columns={columns}
            rows={items.data ?? []}
            keyOf={(i) => i.menu_item_id}
            empty="No items here yet."
          />
        )}

        {activeCategories.length === 0 && !categories.loading && (
          <div className="mt-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              !
            </div>

            <div>
              <p className="text-sm font-semibold text-amber-900">
                No active categories available
              </p>
              <p className="mt-1 text-xs leading-5 text-amber-800">
                Add or restore an active category first — every menu item
                must belong to a category.
              </p>
            </div>
          </div>
        )}
      </Card>

      {editing && (
        <ItemForm
          item={editing}
          categories={activeCategories}
          onClose={() => setEditing(null)}
          onSaved={(name, isNew) => {
            setEditing(null);
            setNotice(
              `"${name}" ${isNew ? "added to the menu" : "saved"}.`
            );
            items.reload();
          }}
        />
      )}
    </>
  );
}

function ItemForm({ item, categories, onClose, onSaved }) {
  const isNew = !item.menu_item_id;
  const { run, busy, error } = useMutation();

  const [form, setForm] = useState({
    category_id: item.category_id ?? (categories[0]?.category_id ?? ""),
    name: item.name ?? "",
    description: item.description ?? "",
    price: item.price ?? "",
    is_available: item.is_available ?? true,
  });

  const set = (key) => (e) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(event) {
    event?.preventDefault();

    // price stays a STRING all the way to the server - money never becomes a
    // JavaScript float on the way in.
    const body = {
      category_id: Number(form.category_id),
      name: form.name.trim(),
      description: form.description.trim() || null,
      price: String(form.price).trim(),
      is_available: form.is_available,
    };

    const result = await run((api) =>
      isNew
        ? api.post("/menu/items", body)
        : api.put(`/menu/items/${item.menu_item_id}`, body)
    );

    if (result.ok) onSaved(body.name, isNew);
  }

  const priceOk =
    String(form.price).trim() !== "" && Number(form.price) > 0;

  return (
    <Modal
      open
      title={isNew ? "Add a menu item" : `Edit ${item.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>

          <Button
            onClick={submit}
            disabled={
              busy ||
              !form.name.trim() ||
              !form.category_id ||
              !priceOk
            }
          >
            {busy ? "Saving..." : isNew ? "Add item" : "Save changes"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-5">
        <ErrorBanner message={error} />

        <div className="rounded-xl border border-brand-100 bg-brand-50/60 p-4">
          <p className="text-sm font-semibold text-brand-900">
            Item information
          </p>
          <p className="mt-1 text-xs leading-5 text-brand-700">
            Add the item details and pricing that will be used for future
            restaurant orders.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category" required>
            <Select
              value={form.category_id}
              onChange={set("category_id")}
              required
            >
              {categories.map((c) => (
                <option key={c.category_id} value={c.category_id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label="Price (₹)"
            required
            error={
              String(form.price).trim() !== "" && !priceOk
                ? "Must be greater than zero."
                : undefined
            }
          >
            <Input
              type="number"
              min="0.01"
              step="0.01"
              value={form.price}
              onChange={set("price")}
              required
              placeholder="120.00"
            />
          </Field>

          <div className="sm:col-span-2">
            <Field label="Item name" required>
              <Input
                value={form.name}
                onChange={set("name")}
                required
                maxLength={100}
                placeholder="Masala Dosa"
              />
            </Field>
          </div>

          <div className="sm:col-span-2">
            <Field label="Description">
              <Textarea
                value={form.description}
                onChange={set("description")}
                rows={3}
                maxLength={1000}
                placeholder="Describe the item, ingredients or serving details..."
              />
            </Field>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={form.is_available}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  is_available: e.target.checked,
                }))
              }
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />

            <span>
              <span className="block text-sm font-semibold text-slate-800">
                Available to order now
              </span>
              <span className="mt-0.5 block text-xs leading-5 text-slate-500">
                Turn this off temporarily if the kitchen cannot prepare
                this item right now.
              </span>
            </span>
          </label>
        </div>

        {!isNew && (
          <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-sm font-bold text-blue-700">
              i
            </div>

            <p className="text-xs leading-5 text-blue-800">
              Changing the price affects future orders only. Orders already
              placed keep the price they were charged.
            </p>
          </div>
        )}

        <button type="submit" className="hidden" aria-hidden />
      </form>
    </Modal>
  );
}

/* ============================================================ shared */

function Notice({ message, onClear }) {
  const ref = useRef(null);

  // Bring the success message into view whenever it appears or changes,
  // so the user sees the result of a toggle even if they were scrolled
  // far down a long table.
  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [message]);

  return (
    <div
      ref={ref}
      role="status"
      className="scroll-mt-24 flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 shadow-sm"
    >
      <div className="flex items-start gap-2">
        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-700">
          ✓
        </span>
        <span className="leading-5">{message}</span>
      </div>

      <button
        type="button"
        onClick={onClear}
        className="shrink-0 rounded-md p-1 text-emerald-600 transition hover:bg-emerald-100 hover:text-emerald-900"
        aria-label="Dismiss"
      >
        ✕
      </button>
    </div>
  );
}