import { chromium } from 'playwright'

const BASE = 'http://127.0.0.1:5174'
let pass = 0, fail = 0
const ok = (n, c, d='') => c ? (pass++, console.log(`PASS  ${n}`)) : (fail++, console.log(`FAIL  ${n}  ${d}`))

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' })
const page = await browser.newPage()
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push(e.message))

// 1. unauthenticated visit redirects to login
await page.goto(BASE + '/', { waitUntil: 'networkidle' })
ok('visiting / while logged out lands on /login', page.url().includes('/login'), page.url())
ok('login form is rendered', await page.locator('input#email').isVisible())
ok('Tailwind styles applied',
  (await page.locator('button[type=submit]').evaluate(el => getComputedStyle(el).backgroundColor)) !== 'rgba(0, 0, 0, 0)')

// 2. wrong password shows the API's message, stays on login
await page.fill('#email', 'admin@hotel.test')
await page.fill('#password', 'wrong-password')
await page.click('button[type=submit]')
await page.waitForSelector('[role=alert]', { timeout: 5000 })
ok('wrong password shows an error banner',
  (await page.locator('[role=alert]').innerText()).includes('Invalid email or password'),
  await page.locator('[role=alert]').innerText())
ok('still on the login page', page.url().includes('/login'))

// 3. correct password -> dashboard
await page.fill('#password', 'test-admin-password')
await page.click('button[type=submit]')
await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 8000 })
ok('correct password navigates to the dashboard', !page.url().includes('/login'), page.url())
await page.waitForSelector('h1', { timeout: 5000 })
ok('dashboard greets the user by name', (await page.locator('h1').innerText()).startsWith('Good day'),
  await page.locator('h1').innerText())
// The room tiles depend on /rooms/stats, which loads after the first paint -
// wait for the tile before asserting, or the check races the fetch.
await page.getByText('Available', { exact: true }).first().waitFor({ timeout: 5000 }).catch(() => {})
ok('room status tiles rendered', (await page.getByText('Available', { exact: true }).count()) > 0)
ok('sidebar shows the Admin menu', (await page.locator('nav a').count()) === 14,
  String(await page.locator('nav a').count()))
// Scope to the app banner: the dashboard's Card components each render their
// own <header>, so a bare `header` locator is ambiguous.
ok('header shows the role', (await page.getByRole('banner').innerText()).includes('Admin'))

// 4. token survives a reload (no flash back to login)
await page.reload({ waitUntil: 'networkidle' })
ok('still logged in after a hard refresh', !page.url().includes('/login'), page.url())

// 5. navigation works and is protected
await page.click('nav a:has-text("Bookings")')
await page.waitForURL('**/bookings')
ok('navigating to Bookings keeps the shell mounted', (await page.locator('nav a').count()) === 14)

// 5b. the menu management screen (Admin can manage the menu)
await page.click('nav a:has-text("Menu")')
await page.waitForURL('**/menu')
// Wait for the Menu page's own heading, not just any h1 - the previous page's
// heading can linger for a tick during the route transition.
await page.waitForFunction(
  () => document.querySelector('h1')?.textContent?.trim() === 'Menu',
  { timeout: 5000 }
).catch(() => {})
const menuH1 = await page.locator('h1').first().innerText().catch(() => '')
ok('Menu page renders', menuH1.includes('Menu'), menuH1)
await page.waitForSelector('table', { timeout: 5000 })
ok('menu shows seeded items', (await page.locator('text=Masala Dosa').count()) > 0)
ok('menu has an Add item action', (await page.locator('button:has-text("Add item")').count()) > 0)
await page.click('button:has-text("Categories")')
await page.waitForSelector('button:has-text("Add category")', { timeout: 5000 })
// The category rows load async after the tab's static chrome - wait for one
// before asserting, or the check races the fetch.
await page.getByText('Beverages').first().waitFor({ timeout: 5000 }).catch(() => {})
ok('categories tab lists seeded categories', (await page.locator('text=Beverages').count()) > 0)

// 5c. the menu-driven order form (no free-text price field anymore)
await page.click('nav a:has-text("Restaurant")')
await page.waitForURL('**/restaurant')
await page.waitForSelector('button:has-text("New order")', { timeout: 5000 })
await page.click('button:has-text("New order")')
await page.waitForSelector('text=Add a dish', { timeout: 5000 })
ok('order form is built around the menu', (await page.locator('text=Add a dish').count()) > 0)
ok('order form has a dish picker, not a price field',
  (await page.locator('select').count()) >= 2 &&
  (await page.locator('input[placeholder="Price"]').count()) === 0)
await page.keyboard.press('Escape')

// 6. a broken token logs you straight back out (the 401 interceptor)
await page.evaluate(() => localStorage.setItem('hms_token', 'tampered.token.value'))
await page.goto(BASE + '/guests')
await page.waitForURL('**/login**', { timeout: 8000 })
await page.waitForLoadState('networkidle')
ok('a tampered token bounces back to /login', page.url().includes('/login'), page.url())
ok('the tampered token was cleared',
  (await page.evaluate(() => localStorage.getItem('hms_token'))) === null)

// 7. role-based menu: a Housekeeping user sees a shorter menu
await page.fill('#email', 'housekeeping-ui@hotel.test')
await page.fill('#password', 'housekeeping-ui-pass')
await page.click('button[type=submit]')
await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 8000 })
const hkLinks = await page.locator('nav a').allInnerTexts()
ok('Housekeeping sees a reduced menu', hkLinks.length === 5, hkLinks.join(', '))
ok('Housekeeping has no Billing link', !hkLinks.includes('Billing'), hkLinks.join(', '))
ok('Housekeeping has no Users link', !hkLinks.includes('Users'), hkLinks.join(', '))

// typing a forbidden URL directly shows the refusal, not the page
await page.goto(BASE + '/billing')
await page.waitForSelector('h2', { timeout: 5000 })
ok('a forbidden URL typed directly is refused',
  (await page.locator('h2').innerText()).includes('Not allowed'),
  await page.locator('h2').innerText())

// 7. role-based menu: a Housekeeping user sees fewer links

await page.screenshot({ path: '/tmp/hms-dashboard.png', fullPage: true })
await browser.close()

console.log(`\nconsole errors: ${errors.length}`)
errors.slice(0, 5).forEach((e) => console.log('  ' + e))
console.log(`\nPASSED: ${pass}  FAILED: ${fail}`)
const unexpected = errors.filter(e => !e.includes('401'))
console.log('unexpected console errors:', unexpected.length)
process.exit(fail === 0 && unexpected.length === 0 ? 0 : 1)
