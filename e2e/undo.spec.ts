// Undo and Redo as buttons in a note's tools: Ctrl+Z and its opposite. A phone has Undo only.

import { expect, isPhone, signInHere, test } from './fixtures'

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
  if (isPhone(page)) {
    await expect(page.getByRole('button', { name: 'Redo typing' })).toHaveCount(0)
    // Synced is the dot alone on a phone: its words are there for screen readers only.
    const words = page.getByText('Synced to main').last()
    expect((await words.boundingBox())!.width).toBeLessThanOrEqual(1)
    return
  }
  await page.getByRole('button', { name: 'Redo typing' }).click()
  await expect(text).toContainText('Hello world')
})
