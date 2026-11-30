// The end of a note (owner's request): a bar at its end fades in only when the note is scrolled
// on past its end, then fades out; the app itself never scrolls, even under a short note.

import type { Page } from '@playwright/test'
import { expect, isPhone, signInHere, test } from './fixtures'

const REPO = 'you/notes'
const LONG = `# Long\n\n${Array.from({ length: 120 }, (_, i) => `Line ${i}.`).join('\n\n')}\n`

test.beforeEach(async ({ fake }) => {
  await fake.addRepo(REPO, {
    '.yeraz.json': '{"name":"Notes"}',
    'Tree/short.md': '# Short\n\nA line.\n',
    'Tree/long.md': LONG,
  })
})

const bar = (page: Page) => page.locator('[data-end]')
const opacity = (page: Page) => bar(page).evaluate((el) => Number(getComputedStyle(el).opacity))

test('a short note: scrolling over it shows its end, and never moves the app', async ({ page }) => {
  await page.goto(`./#/tree/${REPO}/Tree%2Fshort.md`)
  await signInHere(page)
  await expect(page.locator('.cm-content')).toContainText('A line.')
  await expect.poll(() => opacity(page)).toBe(0)
  // A wheel over the note, where there is one (mobile WebKit has no mouse wheel).
  if (!isPhone(page)) {
    await page.locator('.cm-content').hover()
    await page.mouse.wheel(40, 400)
    await expect.poll(() => opacity(page)).toBe(1)
    await expect.poll(() => opacity(page), { timeout: 5_000 }).toBe(0)
  }
  const moved = await page.evaluate(() => {
    window.scrollTo(50, 50)
    document.getElementById('root')!.scrollTop = 50
    const root = document.getElementById('root')!
    return [window.scrollX, window.scrollY, root.scrollTop, root.scrollLeft]
  })
  expect(moved).toEqual([0, 0, 0, 0])
})

test('a long note: its end shows only when scrolled on past it', async ({ page }) => {
  test.skip(isPhone(page), 'A wheel scrolls past the end')
  await page.goto(`./#/tree/${REPO}/Tree%2Flong.md`)
  await signInHere(page)
  await expect(page.locator('.cm-content')).toContainText('Line 0.')
  await page.locator('.cm-content').hover()
  // Scrolling down to the end shows nothing; only the wheel turned on there does.
  await bar(page).evaluate((el) => (el.parentElement!.scrollTop = el.parentElement!.scrollHeight))
  await expect(bar(page)).toBeInViewport()
  await expect.poll(() => opacity(page)).toBe(0)
  await page.mouse.wheel(0, 200)
  await expect.poll(() => opacity(page)).toBe(1)
  await expect.poll(() => opacity(page), { timeout: 5_000 }).toBe(0)
  // Scrolling up, at the end, shows nothing.
  await page.mouse.wheel(0, -50)
  await expect.poll(() => opacity(page)).toBe(0)
})
