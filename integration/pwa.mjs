import { preview } from 'vite'
import { chromium, expect } from '@playwright/test'
const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
try {
  const p = await browser.newPage({ viewport: { width: 320, height: 650 }, isMobile: true, hasTouch: true })
  await p.goto(server.resolvedUrls.local[0])
  await p.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 10000 })
  const result = await p.evaluate(async () => {
    const manifest = await (await fetch(document.querySelector('link[rel=manifest]').href)).json()
    const icons = []
    for (const { src } of manifest.icons) {
      const image = new Image()
      image.src = src
      await image.decode()
      icons.push(image.naturalWidth)
    }
    await fetch('/login')
    await fetch('/api/clinical', { method: 'POST', body: '{}' })
    const entries = await (await caches.open('medi-static-v1')).keys()
    return { icons, mode: manifest.display, paths: entries.map((entry) => new URL(entry.url).pathname) }
  })
  expect(result.icons).toEqual([192, 512])
  expect(result.mode).toBe('standalone')
  expect(result.paths).toContain('/medi-192.png')
  for (const path of result.paths) expect(path).toMatch(/^\/(medi-(192|512)\.png|assets\/[\w.-]+\.woff2)$/)
  console.log('PASS manifest, icons, activated worker and static cache scope', result)
} finally {
  await browser.close()
  await server.close()
}
