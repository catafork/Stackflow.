import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { initializeApp, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { getAuth } from 'firebase-admin/auth'
import { chromium, expect } from '@playwright/test'
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing'
import { doc, getDocFromServer, updateDoc } from 'firebase/firestore'
import { execute, Forbidden } from '../server/clinical.js'
import { Temporal } from '@js-temporal/polyfill'

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099'
const projectId = 'demo-medi'
const app = initializeApp({ projectId })
const db = getFirestore()
const env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8080 } })
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
const base = 'http://127.0.0.1:5174'
const zone = 'Asia/Kathmandu'
const button = (page, name) => page.getByRole('button', { name, exact: true }).click()
const call = (uid, action, data) => execute(db, uid, action, data)
const errors = []
async function person(role) {
  const email = randomUUID() + '@example.test',
    password = randomUUID()
  const { uid } = await getAuth().createUser({ email, password })
  await db.doc('users/' + uid).set({ role, displayName: 'Fictional ' + role, timeZone: zone })
  return { uid, email, password }
}
try {
  const { uid: p, email, password } = await person('patient')
  const { uid: a } = await person('pharmacist')
  const { uid: f } = await person('family')
  const { uid: b } = await person('patient')
  const request = async (uid) => call(uid, 'request', await call(p, 'code', { timeZone: zone }))
  const { id: connectionId } = await request(a)
  await call(p, 'respond', { connectionId, status: 'approved' })
  const { id: family } = await request(f)
  const context = await browser.newContext({ viewport: { width: 360, height: 780 } })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  context.on('weberror', (e) => errors.push(e.error().message))
  await page.goto(base + '/login')
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await button(page, 'Sign in')
  await button(page, 'Family')
  await button(page, 'Approve')
  await button(page, 'Confirm')
  await expect(page.getByText('Fictional family', { exact: true })).toBeVisible()
  await button(page, 'Home')
  const soon = Temporal.Now.zonedDateTimeISO(zone)
    .add({ seconds: 78 })
    .with({ second: 0, millisecond: 0, microsecond: 0, nanosecond: 0 })
  const day = soon.toPlainDate().toString()
  const time = soon.toPlainTime().toString({ smallestUnit: 'minute' })
  const ids = []
  for (const medicine of ['Fixture A', 'Fixture B']) {
    const id = randomUUID()
    await call(a, 'create', {
      id,
      connectionId,
      form: {
        medicine,
        timeZone: zone,
        dosage: '2',
        unit: 'unit',
        frequency: 1,
        times: [time],
        start: day,
        end: day,
        meal: 'After meals',
        supplied: 1,
        quantity: 1,
      },
    })
    ids.push(id + '_' + soon.epochMilliseconds)
  }
  const dose = (id) => db.doc('medicationOccurrences/' + id)
  const read = async (id) => (await dose(id).get()).data()
  const client = (uid) => env.authenticatedContext(uid).firestore()
  const own = client(p),
    other = client(b),
    familyClient = client(f)
  const path = 'medicationOccurrences/' + ids[0]
  await assertFails(getDocFromServer(doc(other, path)))
  await assertSucceeds(getDocFromServer(doc(familyClient, path)))
  await assertFails(updateDoc(doc(familyClient, path), { status: 'taken' }))
  await assertFails(updateDoc(doc(own, path), { status: 'taken', patientId: b }))
  await assert.rejects(call(b, 'dose', { event: 'claim', occurrenceId: ids[0], revision: 0 }), Forbidden)
  await assert.rejects(call(p, 'dose', { event: 'taken', occurrenceId: ids[0], revision: 0 }))
  assert.equal((await read(ids[0])).scheduledAt.toMillis(), soon.epochMilliseconds)
  await expect(page.locator('#today')).toContainText('Fixture')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  const tab = await page.context().newPage()
  await tab.goto(base + '/patient')
  await expect(tab.locator('#today')).toContainText('Fixture')
  console.log('Waiting for two simultaneous scheduled reminders', time, zone)
  const pages = [page, tab]
  const dialogs = async () =>
    (await Promise.all(pages.map((pg) => pg.locator('dialog[open]').count()))).reduce((a, b) => a + b)
  await expect
    .poll(async () => Promise.all(ids.map(async (id) => (await read(id)).status)), { timeout: 95000 })
    .toEqual(['pending_confirmation', 'pending_confirmation'])
  await expect.poll(dialogs).toBeGreaterThan(0)
  const findDialog = async () => {
    await expect.poll(dialogs, { timeout: 20000, intervals: [200, 500] }).toBeGreaterThan(0)
    for (const pg of pages) if (await pg.locator('dialog[open]').count()) return pg
  }
  const first = await findDialog()
  const dialog = first.getByRole('dialog')
  const name = await dialog.locator('h3').innerText()
  const index = name === 'Fixture A' ? 0 : 1
  await button(dialog, 'Need Help')
  await expect(dialog.getByText(/Help request pending/)).toBeVisible()
  const help = (await db.collection('assistanceRequests').where('patientId', '==', p).get()).docs[0]
  assert.equal(help.get('occurrenceId'), ids[index])
  assert.equal(help.get('status'), 'pending')
  const notice = doc(familyClient, 'notifications', help.get('notificationIds')[0])
  await assertSucceeds(getDocFromServer(notice))
  await assertFails(getDocFromServer(doc(other, 'assistanceRequests', help.id)))
  await assert.rejects(call(b, 'cancelHelp', { id: help.id }), Forbidden)
  await button(dialog, 'Taken')
  await expect.poll(async () => (await read(ids[index])).status).toBe('taken')
  assert.ok((await read(ids[index])).responseAt)
  await assert.rejects(call(p, 'dose', { event: 'skipped', revision: 1, occurrenceId: ids[index] }))
  const second = await findDialog()
  await expect(second.getByRole('dialog').locator('h3')).not.toHaveText(name)
  await button(second.getByRole('dialog'), 'Remind Me Later')
  const snoozedId = ids[1 - index]
  await expect.poll(async () => (await read(snoozedId)).status).toBe('snoozed')
  const snoozed = await read(snoozedId)
  assert.ok(Math.abs(snoozed.nextReminderAt.toMillis() - Date.now() - 300000) < 15000)
  assert.equal(snoozed.scheduledAt.toMillis(), soon.epochMilliseconds)
  await Promise.all(pages.map((pg) => pg.reload()))
  await expect(tab.getByText(/Help request pending/)).toBeVisible()
  assert.equal(await dialogs(), 0)
  assert.equal((await read(snoozedId)).nextReminderAt.toMillis(), snoozed.nextReminderAt.toMillis())
  // Advance only the emulator fixture's deadline to avoid waiting five minutes.
  const reactivation = Date.now() + 3000
  await dose(snoozedId).update({ nextReminderAt: Timestamp.fromMillis(reactivation) })
  await expect
    .poll(async () => (await read(snoozedId)).status, { timeout: 15000 })
    .toBe('pending_confirmation')
  assert.ok((await read(snoozedId)).updatedAt.toMillis() >= reactivation)
  const owner = await findDialog()
  assert.equal(await dialogs(), 1)
  await owner.reload()
  await expect(owner.getByRole('button', { name: 'Respond' })).toBeVisible()
  assert.equal(await dialogs(), 0)
  await button(owner, 'Respond')
  await button(owner.getByRole('dialog'), 'Skipped')
  await button(owner.getByRole('dialog'), 'Confirm skipped')
  await expect.poll(async () => (await read(snoozedId)).status).toBe('skipped')
  await expect(owner.getByText('1 of 2 due marked taken').first()).toBeVisible()
  await button(owner, 'Family')
  await owner.locator('.consent .line').filter({ hasText: 'Fictional family' }).getByText('Revoke').click()
  await button(owner, 'Confirm')
  await expect.poll(async () => (await db.doc('connections/' + family).get()).get('status')).toBe('revoked')
  await assertFails(getDocFromServer(notice))
  await assertFails(getDocFromServer(doc(familyClient, path)))
  await button(owner, 'Home')
  await button(owner, 'Cancel request')
  await expect.poll(async () => (await help.ref.get()).get('status')).toBe('cancelled')
  const old = db.collection('medicationOccurrences').doc()
  await old.set({
    ...snoozed,
    id: old.id,
    status: 'scheduled',
    nextReminderAt: null,
    scheduledAt: Timestamp.fromMillis(Date.now() - 7200000),
  })
  await expect.poll(async () => (await old.get()).get('status'), { timeout: 10000 }).toBe('unconfirmed')
  assert.equal((await old.get()).get('responseAt'), null)
  assert.deepEqual(errors, [])
  console.log(
    'PASS patient real-time reminders, two tabs, snooze, refresh, response isolation, consent, help and rules',
  )
} catch (error) {
  for (const c of browser.contexts())
    for (const pg of c.pages()) console.error((await pg.locator('body').innerText()).slice(0, 1000))
  throw error
} finally {
  await browser.close()
  await env.cleanup()
  await deleteApp(app)
}
