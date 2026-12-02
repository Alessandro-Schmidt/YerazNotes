// Undo and Redo as buttons in a note's tools, on a computer: Ctrl+Z and its opposite.

import { expect, signInHere, test } from './fixtures'

test.skip(({ isMobile }) => isMobile, 'The buttons are for computers')

test('Undo takes back what was typed, Redo brings it back', async ({ page, fake }) => {
  await fake.repo('you/engineering').commit({
    message: 'a note',
    additions: [{ path: 'note.md', contents: '# Note\n\nHello\n' }],
  })
  await page.goto('./#/tree/you/engineering/note.md')
  await signInHere(page)
  const text = page.getByRole('textbox', { name: 'Note text' })
  await text.getByText('Hello').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' world')
  await expect(text).toContainText('Hello world')

  await page.getByRole('button', { name: 'Undo typing' }).click()
  await expect(text).not.toContainText('world')
  await page.getByRole('button', { name: 'Redo typing' }).click()
  await expect(text).toContainText('Hello world')
})
