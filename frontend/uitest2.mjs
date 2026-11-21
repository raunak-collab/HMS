
import { chromium } from 'playwright'

const BASE = 'http://127.0.0.1:5174'
let pass = 0, fail = 0
const ok = (n, c, d = '') => c ? (pass++, console.log(`PASS  ${n}`)) : (fail++, console.log(`FAIL  ${n}  ${d}`))

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' })
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } })
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`))

await page.goto(BASE + '/login', { waitUntil: 'networkidle' })
await page.fill('#email', 'admin@hotel.local')
await page.fill('#password', 'seed-admin-pass-123')
await page.click('button[type=submit]')
await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 10000 })
await page.waitForSelector('h1', { timeout: 8000 })
await page.waitForTimeout(1200)
ok('signed in and landed on the dashboard', (await page.locator('h1').innerText()).startsWith('Good day'))

for (const label of ['Today', 'Outstanding', 'Open faults', 'Low stock']) {
  ok(`dashboard panel: ${label}`, await page.locator(`text=${label}`).first().isVisible())
}

const MODULES = ['Bookings','Calendar','Guests','Rooms','Billing','Reports','Restaurant','Menu','Housekeeping','Inventory','Maintenance','Employees','Users']

for (const link of MODULES) {
  await page.click(`nav a:has-text("${link}")`)
  await page.waitForTimeout(1000)
  const h1 = await page.locator('h1').first().innerText().catch(() => '')
  ok(`${link} renders`, h1 === link, `h1 was "${h1}"`)
  ok(`${link} is not a placeholder`, (await page.locator('text=coming in the next pass').count()) === 0)
  ok(`${link} finished loading`, (await page.locator('[role=status]').count()) === 0)
}

// --- Management Reports (Phase 1 summary) ---
await page.click('nav a:has-text("Reports")')
await page.waitForURL('**/reports')
await page.waitForFunction(
  () => document.querySelector('h1')?.textContent?.trim() === 'Reports',
  { timeout: 5000 }
).catch(() => {})
await page.waitForTimeout(900) // let /reports/summary settle
const reportText = await page.locator('main, body').first().innerText()
ok('reports: date-range pickers render', (await page.locator('input[type=date]').count()) >= 2)
ok('reports: revenue KPI renders', /Total revenue/.test(reportText))
ok('reports: occupancy KPI renders', /Occupancy/.test(reportText))
ok('reports: ADR and RevPAR render', /ADR/.test(reportText) && /RevPAR/.test(reportText))
ok('reports: payments & outstanding render', /Payments collected/.test(reportText) && /Outstanding/.test(reportText))
ok('reports: activity counts render', /Arrivals/.test(reportText) && /Cancellations/.test(reportText))
// --- Phase 2: trend chart + room performance ---
ok('reports: revenue trend chart renders', (await page.locator('svg[role=img]').count()) > 0)
ok('reports: chart legend names both series', /Room/.test(reportText) && /Food/.test(reportText))
ok('reports: granularity selector present',
  (await page.locator('select:has(option[value="month"])').count()) > 0)
// Re-read after the async /reports/rooms card settles; table headers are
// uppercased by CSS, and innerText reflects that, so match case-insensitively.
await page.getByText('Room performance').first().waitFor({ timeout: 5000 }).catch(() => {})
await page.waitForTimeout(600)
const perfText = await page.locator('main, body').first().innerText()
ok('reports: room performance tables render',
  /room performance/i.test(perfText) && /revpar/i.test(perfText) && /nights sold/i.test(perfText),
  perfText.slice(0, 120).replace(/\n/g, ' '))
// Phase 3A: restaurant sales + payment summary sections (async cards).
await page.getByText('Restaurant sales').first().waitFor({ timeout: 5000 }).catch(() => {})
await page.getByText('Payment summary').first().waitFor({ timeout: 5000 }).catch(() => {})
await page.waitForTimeout(600)
const p3Text = await page.locator('main, body').first().innerText()
ok('reports: restaurant sales section renders',
  /restaurant sales/i.test(p3Text) && /total sales/i.test(p3Text) &&
  /by category/i.test(p3Text) && /top items/i.test(p3Text),
  p3Text.slice(0, 120).replace(/\n/g, ' '))
ok('reports: payment summary section renders',
  /payment summary/i.test(p3Text) && /collected/i.test(p3Text) &&
  /refunds/i.test(p3Text) && /net collected/i.test(p3Text) && /by method/i.test(p3Text),
  p3Text.slice(0, 120).replace(/\n/g, ' '))

// switching to month must re-query and keep the chart rendered
await page.selectOption('select:has(option[value="month"])', 'month')
await page.waitForTimeout(900)
ok('reports: month granularity still renders a chart',
  (await page.locator('svg[role=img]').count()) > 0)

// --- Reservation Calendar (timeline + availability search) ---
await page.click('nav a:has-text("Calendar")')
await page.waitForURL('**/calendar')
await page.waitForFunction(
  () => document.querySelector('h1')?.textContent?.trim() === 'Calendar',
  { timeout: 5000 }
).catch(() => {})
await page.waitForTimeout(900) // let /rooms and /bookings/calendar settle
// Room lanes: seeded rooms appear as lanes (empty rooms still show).
ok('calendar: room lane 101 renders', (await page.locator('text=101').count()) > 0)
ok('calendar: room lane 202 renders (empty rooms still show)', (await page.locator('text=202').count()) > 0)
// Booking bars: at least one stay in the default window renders as a bar button.
const bars = await page.locator('.relative button[title*="→"]').count()
ok('calendar: booking bars render', bars > 0, String(bars))
// No cancelled bar: the API excludes them, so none should be present.
const cancelledBars = await page.locator('button[title*="Cancelled"]').count()
ok('calendar: no cancelled bars', cancelledBars === 0, String(cancelledBars))
// Availability search tab.
await page.click('button:has-text("Availability")')
await page.waitForSelector('button:has-text("Search")', { timeout: 5000 })
const dateInputs = page.locator('input[type=date]')
await dateInputs.nth(0).fill('2041-06-01')
await dateInputs.nth(1).fill('2041-06-03')
await page.click('button:has-text("Search")')
await page.waitForTimeout(900)
ok('availability search returns rooms for a free window', (await page.locator('table tbody tr').count()) > 0)

// --- Guest 360 detail (extends the existing GuestDetail modal) ---
await page.click('nav a:has-text("Guests")')
await page.waitForURL('**/guests')
await page.waitForTimeout(900)
const guestRows = await page.locator('table tbody tr').count()
ok('there are guests to open', guestRows > 0, String(guestRows))
if (guestRows > 0) {
  await page.locator('table tbody tr').first().click()
  await page.waitForSelector('[role=dialog]', { timeout: 5000 })
  await page.waitForTimeout(1000) // let the /overview fetch settle
  const modal = page.locator('[role=dialog]')
  const text = await modal.innerText()
  ok('guest 360: details render', /Phone|Email|On file since/.test(text))
  ok('guest 360: current stay section renders', /Current stay|No active stay/.test(text))
  ok('guest 360: booking history section renders', text.includes('Booking history'))
  ok('guest 360: payment history section renders', text.includes('Payment history'))
  ok('guest 360: invoice history section renders', text.includes('Invoice history'))
  ok('guest 360: food order history section renders', text.includes('Food order history'))
  ok('guest 360: no error banner in the modal', (await modal.locator('[role=alert]').count()) === 0)
  await page.screenshot({ path: '/tmp/hms-guest360.png' })
  await page.locator('[role=dialog] button[aria-label="Close"]').first().click()
  await page.waitForTimeout(400)
}

await page.click('nav a:has-text("Bookings")')
await page.waitForTimeout(900)
await page.click('button:has-text("New booking")')
await page.waitForSelector('[role=dialog]', { timeout: 5000 })
ok('booking form: step 1', await page.locator('text=1. Who is staying?').isVisible())
ok('booking form: step 2', await page.locator('text=2. When, and how many?').isVisible())
ok('booking form: step 3', await page.locator('text=3. Which room?').isVisible())

await page.fill('input[placeholder="Search by name or phone..."]', 'Book')
await page.waitForTimeout(1100)
const guestOptions = await page.locator('[role=dialog] ul button').count()
ok('guest search returns real people', guestOptions > 0, String(guestOptions))
if (guestOptions > 0) {
  await page.locator('[role=dialog] ul button').first().click()
  await page.waitForTimeout(1600)
  const roomCards = await page.locator('[role=dialog] button:has-text("Room ")').count()
  ok('availability loads rooms free for those dates', roomCards > 0, String(roomCards))
  await page.screenshot({ path: '/tmp/hms-booking-form.png' })
}
await page.locator('[role=dialog] button[aria-label="Close"]').first().click()
await page.waitForTimeout(500)

await page.click('nav a:has-text("Inventory")')
await page.waitForTimeout(1000)
const adjust = page.locator('button:has-text("Adjust")').first()
if (await adjust.count()) {
  await adjust.click()
  await page.waitForSelector('[role=dialog]')
  ok('adjust form asks for a reason', (await page.locator('[role=dialog] >> text=Reason').count()) > 0)
  ok('cannot record a movement without one',
    await page.locator('[role=dialog] button:has-text("Record movement")').isDisabled())
  await page.locator('[role=dialog] button[aria-label="Close"]').first().click()
  await page.waitForTimeout(400)
}
await page.screenshot({ path: '/tmp/hms-inventory.png' })

await page.setViewportSize({ width: 390, height: 844 })
await page.waitForTimeout(700)
const bodyWidth = await page.evaluate(() => document.body.scrollWidth)
ok('no horizontal overflow at phone width', bodyWidth <= 400, `${bodyWidth}px`)

await page.setViewportSize({ width: 1400, height: 950 })
await page.click('nav a:has-text("Bookings")').catch(() => {})
await page.waitForTimeout(1000)
await page.screenshot({ path: '/tmp/hms-bookings.png' })

await browser.close()
const unexpected = errors.filter((e) => !e.includes('401') && !e.includes('403'))
console.log(`\nunexpected console errors: ${unexpected.length}`)
unexpected.slice(0, 6).forEach((e) => console.log('  ' + e))
console.log(`\nPASSED: ${pass}  FAILED: ${fail}`)
process.exit(fail === 0 && unexpected.length === 0 ? 0 : 1)
