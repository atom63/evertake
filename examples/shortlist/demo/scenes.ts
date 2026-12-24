import type { ComparisonScene, Director, Scene } from '../../../src/index.ts' // in your project: from 'evertake'
import { TEST_USER } from '../server.mjs'

/**
 * Opens a page signed in, with the seed data as it was. `page.request` shares its cookies with the page, so one call to
 * the app's own login endpoint signs the browser in and the login screen is never opened. None of this is filmed.
 */
const signedIn = (path: string) => async (page: Director['page'], baseUrl: string) => {
  const post = async (to: string, data = {}) => {
    const response = await page.request.post(new URL(to, baseUrl).href, { data })
    if (!response.ok()) throw new Error(`${to} answered ${response.status()}`)
  }
  await post('/api/login', TEST_USER)
  await post('/api/test/reset') // the scene before this one moved cards and added rows
  await page.goto(new URL(path, baseUrl).href)
  await page.waitForSelector('html[data-ready]')
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
}

/** The app as it was before a change: signed in, with the parts that the change added taken out. */
const without = (path: string, parts: string) => async (page: Director['page'], baseUrl: string) => {
  await signedIn(path)(page, baseUrl)
  await page.addStyleTag({ content: `${parts} { display: none !important; }` })
}

/** Fails the scene when the app did not do what the video says it did. */
const shows = (d: Director, selector: string, text: string) =>
  d.until(() => d.page.locator(selector, { hasText: text }).first().isVisible(), `${selector} never showed "${text}"`)

export const scenes: (Scene | ComparisonScene)[] = [
  {
    id: 'request',
    title: 'Add a request',
    setup: signedIn('/'),
    cursor: { x: 1010, y: 330 },
    async run(d) {
      const form = d.page.getByRole('dialog', { name: 'New request' })
      d.caption('A customer asks for something')
      await d.hold(600)
      await d.click(d.page.getByRole('button', { name: 'New request' }))
      await d.focus(form.getByLabel('Title'))
      await d.type(form.getByLabel('Title'), 'Offer the waitlist by text', 55)
      await d.type(form.getByLabel('Details'), 'Nobody checks email on the way to class.', 32)
      await d.hold(300)
      d.caption('Note who asked, and where it belongs')
      await d.focus(form) // the whole form, now that it has grown
      await d.click(form.getByTitle('Anika Rao'))
      await d.hold(250)
      await d.click(form.getByText('Clients', { exact: true }))
      await d.hold(950)
      d.caption('It’s on the list')
      await d.click(form.getByRole('button', { name: 'Add request' }))
      d.wide()
      await shows(d, '.row', 'Offer the waitlist by text')
      await d.hold(2600)
    },
  },
  {
    id: 'roadmap',
    title: 'Drag it to shipped',
    setup: signedIn('/roadmap'),
    cursor: { x: 640, y: 560 },
    async run(d) {
      const card = (title: string) => d.page.locator('.card', { hasText: title })
      d.caption('Plan by dragging')
      await d.hold(500)
      await d.frame(['planned', 'building', 'shipped'].map(status => `[data-column=${status}] .cards`))
      await d.dragTo(card('Waitlist for full classes'), card('Repeat bookings'), { ay: 0.2 })
      await shows(d, '[data-column=building]', 'Waitlist for full classes')
      await d.hold(900)
      d.caption('Ship it, and everyone who asked hears')
      await d.dragTo(card('Two-way Google Calendar sync'), card('Text reminders'), { ay: 0.2 })
      await shows(d, '[data-column=shipped]', 'Two-way Google Calendar sync')
      await d.hold(500)
      d.wide()
      await d.hold(2800)
    },
  },
  {
    id: 'keyboard',
    title: 'Without the mouse',
    setup: signedIn('/'),
    cursor: { x: 700, y: 690 },
    async run(d) {
      // `Mod` is ⌘ on a Mac and Ctrl elsewhere; the video shows a Mac's keys wherever it is recorded.
      d.caption('Find any request')
      await d.hold(600)
      await d.key('Mod+K', { show: 'Meta+K' })
      const command = d.page.getByLabel('Command', { exact: true })
      await d.focus(d.page.getByRole('dialog', { name: 'Commands' }))
      await d.type(command, 'apple', { click: false })
      await d.hold(700)
      await d.key('Enter')
      d.wide()
      await shows(d, '.detail h2', 'Apple Pay')
      await d.hold(900)
      d.caption('Start building it')
      await d.focus(d.page.locator('.detail .facts'))
      await d.key('S')
      await d.hold(300)
      await d.key('ArrowDown')
      await d.key('ArrowDown')
      await d.hold(300)
      await d.key('Enter')
      await shows(d, '.detail .status', 'Building')
      await d.hold(700)
      d.wide()
      await d.hold(2400)
    },
  },
  {
    // Together: one title typed on both sides, and only one of them says it is a duplicate.
    id: 'duplicates',
    title: 'Catch duplicates (comparison)',
    headline: 'Catch duplicates while they type',
    panel: { width: 680, height: 560 },
    before: { setup: without('/', '.similar') },
    after: { setup: signedIn('/') },
    cursor: { x: 560, y: 300 },
    async run(d) {
      const form = d.page.getByRole('dialog', { name: 'New request' })
      await d.hold(300)
      await d.click(d.page.getByRole('button', { name: 'New request' }))
      await d.type(form.getByLabel('Title'), 'Text reminders for clients', { delay: 70 })
      await d.hold(1200)
    },
  },
  {
    // Sequential: the same request opened in turn.
    id: 'askers',
    title: 'See who asked (comparison)',
    mode: 'sequential',
    panel: { width: 680, height: 560 },
    before: { setup: without('/', '.detail :is(dl, h3, .people)') },
    after: { setup: signedIn('/') },
    captions: {
      before: 'Before: only what they want',
      after: 'After: who asked, and what they pay',
      end: 'Know who you build for',
    },
    cursor: { x: 420, y: 480 },
    async run(d) {
      await d.hold(400)
      await d.click(d.page.locator('.row .what').nth(1))
      await d.page.locator('.detail article').waitFor()
      await d.hold(1900)
    },
  },
]
