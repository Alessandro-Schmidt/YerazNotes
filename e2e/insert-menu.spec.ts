// Settings › Insert menu (owner's request): the items of the menu held Ctrl/Cmd opens, in the
// person's order, some hidden, and their own blocks of Markdown, inserted from it.

import { expect, signInHere, test } from './fixtures'

const REPO = 'you/notes'

test.skip(({ isMobile }) => isMobile, 'Ctrl/Cmd runs on desktop engines')

test.beforeEach(async ({ fake }) => {
  await fake.addRepo(REPO, {
    '.yeraz.json': '{"name":"Notes"}',
    'Work/standup.md': '# Standup\n\nToday.\n',
  })
})

test('the menu follows Settings: order, hidden items, and a block inserted from it', async ({
  page,
  fake,
}) => {
  await page.goto('./#/settings/menu')
  await signInHere(page)
  const items = page.getByRole('list', { name: 'Menu items' })
  await items.getByRole('checkbox', { name: 'Table' }).uncheck()
  // Dragged by its handle above Mention a leaf (and Table, hidden, still in the list).
  const grip = page.getByRole('button', { name: 'Reorder Code block' })
  const target = await items
    .getByRole('listitem')
    .filter({ hasText: 'Mention a note' })
    .boundingBox()
  await grip.hover()
  await page.mouse.down()
  await page.mouse.move(target!.x + 20, target!.y + 4, { steps: 8 })
  await page.mouse.up()
  await expect(items.getByRole('listitem').nth(3)).toContainText('Code block')

  await page.getByRole('button', { name: 'New block' }).click()
  const form = page.getByRole('form', { name: 'Block' })
  await form.getByLabel('Name').fill('Decisions')
  await form.getByLabel('Markdown').fill('## Decisions\n\n- [ ] ')
  await form.getByRole('button', { name: 'Save block' }).click()
  await expect(form).toHaveCount(0)
  // The handle moves with the arrow keys too.
  await page.getByRole('button', { name: 'Reorder Decisions' }).focus()
  for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowUp')
  await expect(items.getByRole('listitem').first()).toContainText('Decisions')

  await page.clock.install()
  await page.goto(`./#/tree/${REPO}/Work%2Fstandup.md`)
  await page.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.down('Control')
  await page.clock.runFor(1000)
  await page.keyboard.up('Control')
  const menu = page.getByRole('menu', { name: 'Insert' })
  await expect(menu).toBeVisible()
  const labels = await menu.getByRole('menuitem').allTextContents()
  expect(labels.slice(0, 1)).toEqual(['Decisions'])
  expect(labels).not.toContain('Table')
  expect(labels.indexOf('Code block')).toBeLessThan(labels.indexOf('Mention a note'))
  // The menu opens on its first item: Enter picks it.
  await expect(menu.getByRole('menuitem', { name: 'Decisions' })).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.type('Ship it')
  await page.keyboard.press('ControlOrMeta+s')
  await expect
    .poll(() => fake.repo(REPO).read('Work/standup.md'))
    .toBe('# Standup\n\nToday.\n## Decisions\n\n- [ ] Ship it')
})

test('every item has its icon; an equation, a diagram and a video are a pick away', async ({
  page,
  fake,
}) => {
  await page.clock.install()
  await page.goto(`./#/tree/${REPO}/Work%2Fstandup.md`)
  await signInHere(page)
  const open = async () => {
    await page.keyboard.down('Control')
    await page.clock.runFor(1000)
    await page.keyboard.up('Control')
    const menu = page.getByRole('menu', { name: 'Insert' })
    await expect(menu).toBeVisible()
    return menu
  }
  await page.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+End')
  const menu = await open()
  const items = menu.getByRole('menuitem')
  const count = await items.count()
  expect(count).toBeGreaterThanOrEqual(21)
  await expect(menu.locator('.cm-menu-icon')).toHaveCount(count)
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/insert-menu.png` })

  await menu.getByRole('menuitem', { name: 'Equation' }).click()
  await page.keyboard.type('E = mc^2')
  await page.keyboard.press('ControlOrMeta+End')
  await (await open()).getByRole('menuitem', { name: 'YouTube video' }).click()
  // The link's start is selected: what is pasted (or typed) replaces it.
  await page.keyboard.type('https://youtu.be/dQw4w9WgXcQ')
  await page.keyboard.press('ControlOrMeta+s')
  await expect
    .poll(() => fake.repo(REPO).read('Work/standup.md'))
    .toBe('# Standup\n\nToday.\n\n$$\nE = mc^2\n$$\n\nhttps://youtu.be/dQw4w9WgXcQ')
})
