/**
 * Browser regression checks for the three manual-testing failures that the
 * API tests cannot see (they were in the UI, or only visible through it).
 *
 *   API on :5000 (npm run dev in backend), Vite on :5174:
 *     npx vite --port 5174 --host 127.0.0.1
 *   node uitest-fixes.mjs
 *
 * Env: UI_URL, API_URL, UI_EMAIL, UI_PASSWORD (default: the seeded admin).
 */
import { chromium } from 'playwright'

const BASE = process.env.UI_URL || 'http://127.0.0.1:5174'
const API = (process.env.API_URL || 'http://localhost:5000') + '/api'
const EMAIL = process.env.UI_EMAIL || 'admin@hotel.local'
const PASSWORD = process.env.UI_PASSWORD || 'seed-admin-pass-123'

let pass = 0, fail = 0
const ok = (n, c, d = '') => c ? (pass++, console.log(`PASS  ${n}`)) : (fail++, console.log(`FAIL  ${n}  ${d}`))
const today = (o = 0) => { const d = new Date(); d.setDate(d.getDate() + o); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` }
const tag = Date.now().toString().slice(-6)

const token = (await (await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) })).json()).token
const api = async (m, p, b) => { const r = await fetch(API + p, { method: m, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json().catch(() => null) } }

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' })
const page = await browser.newPage()
await page.goto(BASE + '/login')
await page.fill('#email', EMAIL); await page.fill('#password', PASSWORD)
await page.click('button[type=submit]'); await page.waitForURL((u) => !u.pathname.includes('/login'))

// --- FAILURE 1: Add item -> + New unit -> a new unit -> it saves and is used
console.log('\n--- inventory: + New unit ---')
for (const how of ['Add button', 'Enter key']) {
  const unit = `u${how === 'Enter key' ? 'k' : 'b'}${tag}`
  const posts = []
  const onReq = (r) => { if (r.url().includes('/api/inventory') && r.method() === 'POST') posts.push({ url: r.url(), body: JSON.parse(r.postData() || '{}') }) }
  page.on('request', onReq)
  await page.goto(BASE + '/inventory', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Add item' }).click()
  const d = page.getByRole('dialog'); await d.waitFor()
  const itemName = `UI unit item ${how} ${tag}`
  await d.locator('input').first().fill(itemName)
  await page.getByRole('button', { name: '+ New unit' }).click()
  ok(`[${how}] Save is held while a new unit is typed but not added`, await page.getByRole('button', { name: 'Save' }).isDisabled())
  await page.getByPlaceholder('e.g. cartons').fill(unit)
  if (how === 'Enter key') await page.getByPlaceholder('e.g. cartons').press('Enter')
  else await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.waitForTimeout(1000)
  ok(`[${how}] the typed unit is what reached the backend`, posts.some((p) => p.url.endsWith('/inventory/units') && p.body.unit_name === unit), JSON.stringify(posts))
  ok(`[${how}] Enter did not submit the item form early`, !posts.some((p) => p.url.endsWith('/api/inventory')))
  const sel = d.locator('select').first()
  ok(`[${how}] the new unit is in the dropdown and selected`,
    (await sel.locator('option').allInnerTexts()).includes(`${unit} (custom)`) && (await sel.inputValue()) === unit)
  if (await d.isVisible()) await page.getByRole('button', { name: 'Save' }).click({ timeout: 5000 }).catch(() => {})
  await page.waitForTimeout(1000)
  const created = posts.find((p) => p.url.endsWith('/api/inventory'))
  ok(`[${how}] the item was saved with that unit`, created?.body.unit === unit && !(await d.isVisible()), JSON.stringify(created?.body))
  page.off('request', onReq)
}

// --- FAILURE 2: New booking must not offer or submit a past range --------
console.log('\n--- new booking: past dates ---')
const g = (await api('POST', '/guests', { full_name: `UI Past ${tag}`, phone: `93${tag}11`, id_type: 'Aadhaar', id_number: `${tag}123456` })).body
const posts2 = []; const avail = []
page.on('request', (r) => { if (r.url().includes('/rooms/available')) avail.push(r.url()); if (r.url().endsWith('/api/bookings') && r.method() === 'POST') posts2.push(r.postData()) })
await page.goto(BASE + '/bookings', { waitUntil: 'networkidle' })
await page.getByRole('button', { name: 'New booking' }).click()
let d = page.getByRole('dialog'); await d.waitFor()
await d.getByPlaceholder('Search by name or phone...').fill(g.full_name)
await d.getByRole('button', { name: new RegExp(g.full_name) }).click()
const dates = d.locator('input[type=date]')
ok('check-in cannot be picked before today (min)', (await dates.nth(0).getAttribute('min')) === today())
await page.waitForTimeout(800)
await d.getByRole('button', { name: /^Room / }).first().click()
avail.length = 0
await dates.nth(0).fill(today(-7)); await dates.nth(1).fill(today(-4))
await page.waitForTimeout(1000)
ok('no availability is fetched for a past range', avail.length === 0, avail.join(' '))
ok('no room is offered for a past range', (await d.getByRole('button', { name: /^Room / }).count()) === 0)
ok('the form says why', (await d.innerText()).includes('Check-in cannot be in the past.'))
ok('Confirm booking is disabled', await page.getByRole('button', { name: 'Confirm booking' }).isDisabled())
await page.getByRole('button', { name: 'Confirm booking' }).click({ force: true }).catch(() => {})
await page.waitForTimeout(500)
ok('nothing was submitted', posts2.length === 0, posts2.join(' '))
await page.getByRole('button', { name: 'Cancel' }).first().click().catch(() => {})

// --- FAILURE 3: same-day checkout + clean -> room offered for today -----
console.log('\n--- same-day early checkout: New booking offers the room for today ---')
const room = (await api('POST', '/rooms', { room_number: `U${tag}`, floor: 1, room_type: 'Standard', price_per_night: 1500, capacity: 2 })).body
const b = (await api('POST', '/bookings', { guest_id: g.guest_id, room_id: room.room_id, check_in: today(), check_out: today(2) })).body
await api('POST', `/bookings/${b.booking_id}/check-in`)
await api('POST', `/bookings/${b.booking_id}/check-out`)
const emp = (await api('POST', '/employees', { full_name: `UI Cleaner ${tag}`, phone: `95${tag}33`, department: 'Housekeeping', role: 'Cleaner', joining_date: '2026-01-01', salary: 15000 })).body
const task = (await api('GET', `/housekeeping?room_id=${room.room_id}&status=Pending`)).body[0]
await api('PUT', `/housekeeping/${task.housekeeping_id}`, { status: 'Completed', employee_id: emp.employee_id })
ok('room is Available after the clean', (await api('GET', `/rooms/${room.room_id}`)).body.status === 'Available')
await page.goto(BASE + '/bookings', { waitUntil: 'networkidle' })
await page.getByRole('button', { name: 'New booking' }).click()
d = page.getByRole('dialog'); await d.waitFor()
await page.waitForTimeout(1000)   // default dates are today -> tomorrow
ok(`Room U${tag} is offered for today`, (await d.getByRole('button', { name: new RegExp(`^Room U${tag}`) }).count()) === 1)

await browser.close()
console.log(`\nPASSED: ${pass}   FAILED: ${fail}`)
process.exit(fail ? 1 : 0)
