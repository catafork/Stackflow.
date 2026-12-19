import { test, expect } from '@playwright/test'

// Run against an unconfigured development server.
for (const width of [360, 1366]) {
  test('public navigation at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    for (const name of ['Pharmacist','Patient','Family member']) {
      await page.getByRole('button', { name: new RegExp('^' + name) }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
    }
    await page.getByText('Get started').click()
    await expect(page.getByText('Firebase setup required')).toBeVisible()
  })
}
for (const role of ['pharmacist', 'patient', 'family']) {
  test('protect ' + role, async ({ page }) => {
    for (const suffix of ['', '/account']) {
      await page.goto('/' + role + suffix)
      await expect(page).toHaveURL(/\/login$/)
      await expect(page.getByText('Firebase setup required')).toBeVisible()
    }
  })
}
