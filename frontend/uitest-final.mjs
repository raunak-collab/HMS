/**
 * Browser regression checks for the final fix pass (the UI half of
 * backend/test-final-fixes.js).
 *
 *   API on :5000 (npm run dev in backend), Vite on :5174:
 *     npx vite --port 5174 --host 127.0.0.1
 *   node uitest-final.mjs
 *
 * Env: UI_URL, API_URL, UI_EMAIL, UI_PASSWORD (default: the seeded admin).
 *
 *   1. Housekeeping: Save is disabled (and says why) while an InProgress/
 *      Completed task has nobody assigned; an assigned task shows its
 *      assignee even for a role that cannot read the staff list.
 *   2. Restaurant sees inventory with Adjust only - no Add item / Edit.
 *   3. Guest 360 invoice history lists the dishes inside the invoice, once.
 *   4. Duplicate warning says PHONE or ID; no "86" on the menu screens.
 */
import { chromium } from 'playwright'

const BASE = process.env.UI_URL || 'http://127.0.0.1:5174'
const API = (process.env.API_URL || 'http://localhost:5000') + '/api'
const EMAIL = process.env.UI_EMAIL || 'admin@hotel.local'
const PASSWORD = process.env.UI_PASSWORD || 'seed-admin-pass-123'

let pass = 0, fail = 0
const ok = (n, c, d = '') => c ? (pass++, console.log(`PASS  ${n}`)) : (fail++, console.log(`FAIL  ${n}  ${d}`))
const today = (o = 0) => { const d = new Date(); d.setDate(d.getDate() + o); return d.toISOString().slice(0, 10) }
const tag = Date.now().toString().slice(-6)

const login = async (email, password) =>
  (await (await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).json()).token
const token = await login(EMAIL, PASSWORD)
const api = async (m, p, b, tok = token) => {
  const r = await fetch(API + p, { method: m, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` }, body: b ? JSON.stringify(b) : undefined })
  return { status: r.status, body: await r.json().catch(() => null) }
}
async function roleUser(role) {
  const email = `ui-final-${role.toLowerCase()}-${tag}@hotel.test`, password = `ui-final-${role.toLowerCase()}-1`
  await api('POST', '/auth/register', { full_name: `UI ${role}`, email, password, role })
  return { email, password }
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' })
async function signedInPage(email, password) {
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  await page.goto(BASE + '/login')
  await page.fill('#email', email); await page.fill('#password', password)
  await page.click('button[type=submit]'); await page.waitForURL((u) => !u.pathname.includes('/login'))
  return page
}

// --- fixtures ---------------------------------------------------------------
const room = (await api('POST', '/rooms', { room_number: `U${tag}`.slice(0, 10), floor: 5, room_type: 'Standard', price_per_night: 1200, capacity: 2 })).body
const cleaner = (await api('POST', '/employees', { full_name: `UI Cleaner ${tag}`, phone: `91${tag}44`.slice(0, 10), department: 'Housekeeping', role: 'Cleaner', joining_date: '2026-01-01', salary: 15000 })).body
const unassigned = (await api('POST', '/housekeeping', { room_id: room.room_id, remarks: `ui-unassigned-${tag}` })).body
const assigned = (await api('POST', '/housekeeping', { room_id: room.room_id, employee_id: cleaner.employee_id, remarks: `ui-assigned-${tag}` })).body

// ===========================================================================
console.log('\n--- 1  housekeeping: no Save without an assignee ---')
const admin = await signedInPage(EMAIL, PASSWORD)
await admin.goto(BASE + '/housekeeping', { waitUntil: 'networkidle' })
await admin.locator('tr', { hasText: `ui-unassigned-${tag}` }).getByRole('button', { name: 'Update' }).click()
let dlg = admin.getByRole('dialog'); await dlg.waitFor()
const statusSel = dlg.locator('select').first()
const saveBtn = dlg.getByRole('button', { name: 'Save' })
for (const s of ['InProgress', 'Completed']) {
  await statusSel.selectOption(s)
  ok(`[${s}] Save is disabled with nobody assigned`, await saveBtn.isDisabled())
  ok(`[${s}] the form says an assignee is required`, await dlg.getByRole('alert').isVisible())
}
await dlg.getByLabel('Assigned to').selectOption(String(cleaner.employee_id))
await statusSel.selectOption('InProgress')
ok('Save is enabled once someone is assigned', await saveBtn.isEnabled())
await saveBtn.click(); await dlg.waitFor({ state: 'detached' })
const after = (await api('GET', `/housekeeping/${unassigned.housekeeping_id}`)).body
ok('the saved task is InProgress with that employee', after?.status === 'InProgress' && after?.employee_id === cleaner.employee_id, JSON.stringify(after))

// Housekeeping role cannot read /employees - it must still SEE who is assigned.
const hkUser = await roleUser('Housekeeping')
const hk = await signedInPage(hkUser.email, hkUser.password)
await hk.goto(BASE + '/housekeeping', { waitUntil: 'networkidle' })
await hk.locator('tr', { hasText: `ui-assigned-${tag}` }).getByRole('button', { name: 'Update' }).click()
dlg = hk.getByRole('dialog'); await dlg.waitFor()
const shown = await dlg.getByLabel('Assigned to').evaluate((el) => el.options[el.selectedIndex]?.text)
ok('Housekeeping role sees the real assignee, not "Unassigned"', shown === `UI Cleaner ${tag}`, shown)
ok('...and can move the assigned task forward', await dlg.getByRole('button', { name: 'Save' }).isEnabled())
await hk.context().close()

// ===========================================================================
console.log('\n--- 2  Restaurant: inventory is view + adjust only ---')
const restUser = await roleUser('Restaurant')
const rest = await signedInPage(restUser.email, restUser.password)
await rest.goto(BASE + '/inventory', { waitUntil: 'networkidle' })
ok('Restaurant does not see "Add item"', await rest.getByRole('button', { name: 'Add item' }).count() === 0)
ok('Restaurant does not see any "Edit" button', await rest.getByRole('button', { name: 'Edit', exact: true }).count() === 0)
ok('Restaurant does see "Adjust"', await rest.getByRole('button', { name: 'Adjust' }).count() > 0)
ok('Restaurant does see "History"', await rest.getByRole('button', { name: 'History' }).count() > 0)

// ===========================================================================
console.log('\n--- 4b  no "86" on the menu screens ---')
await rest.goto(BASE + '/menu', { waitUntil: 'networkidle' })
ok('Menu page has no "86" wording', !/\b86\b/.test(await rest.locator('body').innerText()))
await rest.goto(BASE + '/restaurant', { waitUntil: 'networkidle' })
ok('Restaurant page has no "86" wording', !/\b86\b/.test(await rest.locator('body').innerText()))
await rest.context().close()

// ===========================================================================
console.log('\n--- 3  Guest 360 invoice history shows the food ---')
const cat = (await api('POST', '/menu/categories', { name: `UI Cat ${tag}` })).body
const dish = (await api('POST', '/menu/items', { category_id: cat.category_id, name: `UI Paneer ${tag}`, price: 150 })).body
const guestName = `UI Invoice ${tag}`
const g = (await api('POST', '/guests', { full_name: guestName, phone: `90${tag}55`.slice(0, 10), id_type: 'Aadhaar', id_number: `${tag}5500000`.slice(0, 12) })).body
const room2 = (await api('POST', '/rooms', { room_number: `V${tag}`.slice(0, 10), floor: 5, room_type: 'Standard', price_per_night: 1000, capacity: 2 })).body
const bk = (await api('POST', '/bookings', { guest_id: g.guest_id, room_id: room2.room_id, check_in: today(0), check_out: today(1), adults: 1 })).body
await api('POST', `/bookings/${bk.booking_id}/check-in`)
await api('POST', '/food-orders', { booking_id: bk.booking_id, items: [{ menu_item_id: dish.menu_item_id, quantity: 2 }] })
const inv = (await api('POST', `/invoices/${bk.booking_id}`, {})).body

await admin.goto(BASE + '/guests', { waitUntil: 'networkidle' })
await admin.getByPlaceholder('Search by name or phone...').fill(guestName)
await admin.locator('tr', { hasText: guestName }).first().click()
dlg = admin.getByRole('dialog'); await dlg.waitFor()
const charges = dlg.getByTestId(`invoice-${inv.invoice_id}-charges`)
await charges.waitFor()
const text = await charges.innerText()
ok('invoice history shows the dish by name', text.includes(`UI Paneer ${tag}`), text)
ok('the dish appears exactly once in that invoice', text.split(`UI Paneer ${tag}`).length - 1 === 1, text)
ok('it shows the quantity (2 ×)', /2 × UI Paneer/.test(text), text)
ok('the room line is shown too', /Room .*1 night/.test(text), text)
const rowText = await charges.locator('xpath=ancestor::tr[1]').innerText()
const gt = Number(inv.grand_total).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
ok('grand total cell is the invoice\'s own stamped total', rowText.includes(gt), `${gt} not in: ${rowText}`)
await dlg.getByRole('button', { name: 'Close' }).last().click()

// ===========================================================================
console.log('\n--- 4  duplicate warning says PHONE or ID ---')
const PHONE = `89${tag}66`.slice(0, 10), AADHAAR = `${tag}6600000`.slice(0, 12)
await api('POST', '/guests', { full_name: `UI Dup ${tag}`, phone: PHONE, id_type: 'Aadhaar', id_number: AADHAAR })

async function tryAdd(phone, idNumber) {
  await admin.goto(BASE + '/guests', { waitUntil: 'networkidle' })
  await admin.getByRole('button', { name: 'Add guest' }).click()
  const d = admin.getByRole('dialog'); await d.waitFor()
  const inputs = d.locator('input')
  await inputs.nth(0).fill(`UI Someone ${tag}`)
  await inputs.nth(1).fill(phone)
  await d.locator('select').first().selectOption('Aadhaar')
  await inputs.nth(3).fill(idNumber)
  await admin.getByRole('button', { name: 'Add guest' }).last().click()
  const h = d.getByTestId('duplicate-headline'); await h.waitFor()
  return { headline: await h.innerText(), labels: await d.getByTestId('match-label').allInnerTexts() }
}
let res = await tryAdd(PHONE, `${tag}7700000`.slice(0, 12))
ok('phone-only match: headline says PHONE', /matched by PHONE$/.test(res.headline), res.headline)
ok('phone-only match: row label says PHONE', res.labels.some((l) => l === 'Matched by PHONE'), JSON.stringify(res.labels))
res = await tryAdd(`88${tag}77`.slice(0, 10), AADHAAR)
ok('ID-only match: headline says ID', /matched by ID$/.test(res.headline), res.headline)
ok('ID-only match: row label says ID', res.labels.some((l) => l === 'Matched by ID'), JSON.stringify(res.labels))
res = await tryAdd(PHONE, AADHAAR)
ok('ID + phone match: headline says both', /matched by ID and PHONE$/.test(res.headline), res.headline)
ok('ID + phone match: row label says both', res.labels.some((l) => l === 'Matched by ID + PHONE'), JSON.stringify(res.labels))

await browser.close()
console.log(`\nPASSED: ${pass}   FAILED: ${fail}`)
process.exit(fail ? 1 : 0)
