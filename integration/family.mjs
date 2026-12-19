import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { initializeApp, deleteApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing'
import { doc, getDocFromServer, setDoc, updateDoc, collection, getDocs } from 'firebase/firestore'
import { chromium, expect } from '@playwright/test'
import { execute, Forbidden } from '../server/clinical.js'
import { Temporal } from '@js-temporal/polyfill'
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099'
const projectId = 'demo-medi'
const app = initializeApp({ projectId })
const db = getFirestore()
const env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8080 } })
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
const call = (uid, action, data) => execute(db, uid, action, data)
const zone = 'Asia/Kathmandu'
const client = (uid) => env.authenticatedContext(uid).firestore()
const click = (page, name) => page.getByRole('button', { name, exact: true }).click()
const errors = []
async function person(role, name, login = false) {
  const email = randomUUID() + '@example.test',
    password = randomUUID()
  const { uid } = await getAuth().createUser({ email, password })
  await db.doc('users/' + uid).set({ role, displayName: name, timeZone: zone })
  if (!login) return uid
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } })
  page.setDefaultTimeout(10000)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto('http://127.0.0.1:5174/login')
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await click(page, 'Sign in')
  await page.waitForURL('**/' + role)
  return { uid, page }
}
const read = async (path) => (await db.doc(path).get()).data()
async function connect(uid, p, monitoring = true) {
  const { id } = await call(uid, 'request', await call(p, 'code', { timeZone: zone }))
  await call(p, 'respond', { connectionId: id, status: 'approved', monitoring })
  return { connectionId: id, grantId: (await read('connections/' + id)).grantId }
}
try {
  const { uid: f, page } = await person('family', 'Care One', true)
  const g = await person('family', 'Care Two')
  const p = await person('patient', 'Patient One')
  const q = await person('patient', 'Patient Two')
  const a = await person('pharmacist', 'Test pharmacist')
  const { connectionId: pharmacy } = await connect(a, p, false)
  const id = randomUUID()
  const next = Temporal.Now.zonedDateTimeISO(zone).add({ days: 1 }).toPlainDate().toString()
  await call(a, 'create', {
    id,
    connectionId: pharmacy,
    form: {
      medicine: 'Circle fixture',
      timeZone: zone,
      dosage: '1',
      unit: 'unit',
      frequency: 1,
      times: ['08:00'],
      start: next,
      end: next,
      meal: 'After meals',
      instructions: 'Fixture note',
      quantity: 1,
      supplied: 1,
    },
  })
  const { code } = await call(p, 'code', { timeZone: zone })
  await page.getByLabel('Patient connection code').fill(code)
  await click(page, 'Request access')
  await expect(page.getByText(/Request · .*pending/)).toBeVisible()
  const link = (await db.collection('connections').where('familyId', '==', f).get()).docs[0]
  const connectionId = link.id
  const family = client(f)
  await assertFails(
    setDoc(doc(family, 'careEvents', 'forged'), {
      patientId: p,
      scope: 'care',
      type: 'medication.confirmed',
    }),
  )
  const rx = doc(family, 'prescriptions', id)
  await assertFails(getDocFromServer(rx))
  await assert.rejects(call(f, 'request', await call(p, 'code', { timeZone: zone })))
  await call(p, 'respond', { connectionId, status: 'approved', monitoring: true })
  const access = { connectionId, grantId: (await link.ref.get()).get('grantId') }
  await assertSucceeds(getDocFromServer(rx))
  const audit = await db.collection('careEvents').where('entityId', '==', id).get()
  assert.equal(audit.size, 1)
  const eventDoc = doc(family, 'careEvents', audit.docs[0].id)
  await assertSucceeds(getDocFromServer(eventDoc))
  await assertFails(updateDoc(eventDoc, { actorId: f }))
  await assertFails(updateDoc(rx, { dosage: '0' }))
  await expect(page.getByText('Circle fixture', { exact: true }).first()).toBeVisible()
  await expect(page.locator('.inbox')).toContainText('1 unread')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  const other = await connect(g, p)
  const roster = collection(family, 'users/' + p + '/careCircle')
  await assertFails(getDocs(roster))
  await call(p, 'sharing', { connectionId, phone: '+9779800000000', showCircle: true })
  await click(page, 'Care Circle')
  await expect(page.getByText('Care Two', { exact: true })).toBeVisible()
  await page.getByText('Connection history', { exact: true }).click()
  await expect(page.getByText('connection · approved', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'SMS' })).toHaveAttribute('href', 'sms:+9779800000000')
  await call(p, 'sharing', { connectionId, phone: '', showCircle: false })
  await expect(page.getByRole('link', { name: 'SMS' })).toHaveCount(0)
  await assertFails(getDocs(roster))
  const { id: request } = await call(p, 'help', { message: 'Fixture assistance' })
  const helpPath = 'assistanceRequests/' + request
  const pending = await read(helpPath)
  await click(page, 'Home')
  await click(page, 'Help (1)')
  await expect(page.getByText('Fixture assistance')).toBeVisible()
  await page.locator('.inbox > button').click()
  await page.locator('.inbox article').filter({ hasText: 'Help requested' }).getByText('Mark read').click()
  await expect(page.locator('.inbox')).toContainText('1 unread')
  await page.keyboard.press('Escape')
  const notices = await Promise.all(pending.notificationIds.map((n) => read('notifications/' + n)))
  assert.ok(notices.find((n) => n.recipientId === f).readAt)
  assert.equal(notices.find((n) => n.recipientId === g).readAt, null)
  await assert.rejects(
    call(g, 'markRead', {
      ...other,
      id: pending.notificationIds[notices.findIndex((n) => n.recipientId === f)],
    }),
    Forbidden,
  )
  const race = await Promise.allSettled([
    call(f, 'acknowledge', { ...access, id: request }),
    call(g, 'acknowledge', { ...other, id: request }),
  ])
  assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1)
  const owner = await read(helpPath)
  assert.ok(owner.acknowledgedAt)
  await expect(page.getByText(/acknowledged at/)).toBeVisible()
  const winner = owner.handlerId === f
  await assert.rejects(
    call(winner ? g : f, 'resolve', { ...(winner ? other : access), id: request }),
    Forbidden,
  )
  await call(owner.handlerId, 'resolve', {
    ...(winner ? access : other),
    id: request,
    notes: 'Fictional case checked',
  })
  assert.ok((await read(helpPath)).resolvedAt)
  await expect(page.getByText(/Resolved /)).toBeVisible()
  await expect(page.getByText('Resolution: Fictional case checked')).toBeVisible()
  await page.getByText('Case history', { exact: true }).click()
  await expect(page.getByText('assistance · resolved', { exact: true })).toBeVisible()
  const again = await call(p, 'help', { message: 'Second fixture' })
  await click(page, 'Acknowledge')
  await expect(page.getByText('Mark resolved')).toBeVisible()
  await click(page, 'Release to circle')
  await expect(page.getByText('Acknowledge', { exact: true })).toBeVisible()
  await assert.rejects(call(f, 'release', { ...access, id: again.id }))
  await click(page, 'Acknowledge')
  await expect(page.getByText('Mark resolved')).toBeVisible()
  const events = await db.collection('careEvents').where('entityId', '==', again.id).get()
  assert.equal(events.docs.filter((d) => d.get('type') === 'assistance.released').length, 1)
  assert.equal(events.docs.filter((d) => d.get('type') === 'assistance.acknowledged').length, 2)
  const doseRef = db.collection('medicationOccurrences').doc()
  const template = (
    await db.collection('medicationOccurrences').where('prescriptionId', '==', id).get()
  ).docs[0].data()
  await doseRef.set({
    ...template,
    id: doseRef.id,
    status: 'pending_confirmation',
    responseVersion: 1,
    scheduledAt: Timestamp.fromMillis(Date.now() - 5000),
  })
  await click(page, 'Home')
  await expect(page.getByText('0% marked taken')).toBeVisible()
  await call(p, 'dose', { event: 'taken', revision: 1, occurrenceId: doseRef.id })
  await assert.rejects(call(p, 'dose', { event: 'taken', revision: 1, occurrenceId: doseRef.id }))
  assert.equal((await db.collection('careEvents').where('entityId', '==', doseRef.id).get()).size, 1)
  await assert.rejects(call(f, 'dose', { event: 'taken', revision: 1, occurrenceId: doseRef.id }), Forbidden)
  await expect(page.getByText('100% marked taken')).toBeVisible()
  await click(page, 'Activity')
  await page.getByLabel('Recorded status').selectOption('skipped')
  await expect(page.getByText('No records for this view.')).toBeVisible()
  await page.getByLabel('Recorded status').selectOption('taken')
  await page.getByText('Reminder and response history', { exact: true }).click()
  await expect(page.getByText('medication · confirmed', { exact: true })).toBeVisible()
  await click(page, 'Notifications')
  await page.getByLabel('Notification category').selectOption('medication')
  await expect(page.locator('.inbox article')).toHaveCount(1)
  await page.getByLabel('Notification category').selectOption('')
  await page.keyboard.press('Escape')
  assert.equal((await read('assistanceRequests/' + again.id)).status, 'acknowledged')
  await click(page, 'Reports')
  await expect(page.getByText('100% marked taken')).toHaveCount(3)
  await page.locator('.trend').first().click()
  await expect(page.getByText('Show all selected dates')).toBeVisible()
  const yesterday = Temporal.Now.zonedDateTimeISO(zone).subtract({ days: 1 }).toPlainDate().toString()
  await page.getByLabel('Through').fill(yesterday)
  await expect(page.getByText('No doses due')).toBeVisible()
  await call(a, 'edit', {
    id,
    connectionId: pharmacy,
    version: 1,
    form: {
      medicine: 'Updated name',
      timeZone: zone,
      dosage: '2',
      unit: 'unit',
      frequency: 1,
      times: ['08:00'],
      start: next,
      end: next,
      meal: 'After meals',
      instructions: 'Updated note',
      quantity: 1,
      supplied: 1,
    },
  })
  await click(page, 'Notifications')
  await expect(page.locator('.inbox')).toContainText('Prescription change')
  await expect(page.locator('.inbox')).toContainText('Medication update')
  await page.keyboard.press('Escape')
  const nextLink = await connect(f, q)
  await assert.rejects(call(f, 'acknowledge', { ...nextLink, id: again.id }), Forbidden)
  await page.getByLabel('Connected patients').selectOption(nextLink.connectionId)
  await expect(page.locator('.family-home')).toContainText('Patient Two')
  await expect(page.getByText('Circle fixture', { exact: true })).toHaveCount(0)
  await page.getByText('Patient One · 1 open help request · View').click()
  await expect(page.getByText('Second fixture')).toBeVisible()
  await click(page, 'Care Circle')
  await click(page, 'Disconnect')
  await click(page, 'Confirm disconnect')
  await expect.poll(async () => (await read('connections/' + connectionId)).status).toBe('revoked')
  assert.equal((await read('assistanceRequests/' + again.id)).status, 'pending')
  await assertFails(getDocFromServer(rx))
  await assertFails(getDocFromServer(doc(family, helpPath)))
  await assertFails(getDocFromServer(eventDoc))
  await assert.rejects(call(f, 'acknowledge', { ...access, id: again.id }), Forbidden)
  const legacy = await connect(f, p, false)
  await assertFails(getDocFromServer(rx))
  await call(p, 'sharing', { connectionId: legacy.connectionId, phone: '', showCircle: false })
  await assertSucceeds(getDocFromServer(rx))
  await call(p, 'respond', { connectionId, status: 'revoked' })
  await assertFails(getDocFromServer(rx))
  await expect(page.getByLabel('Connected patients')).toHaveValue(nextLink.connectionId)
  await expect(page.locator('option:checked').filter({ hasText: 'Patient Two' })).toHaveCount(1)
  await expect(page.getByText('Patient One', { exact: true })).toHaveCount(0)
  await page.context().setOffline(true)
  await expect(page.getByText(/Offline|Waiting for a connection/)).toBeVisible()
  await expect(page.getByLabel('Connected patients')).toHaveCount(0)
  await page.context().setOffline(false)
  assert.deepEqual(errors, [])
  console.log(
    'PASS: family monitoring, patient switching, consent, shared assistance race, reports, private read states and revocation',
  )
} finally {
  await browser.close()
  await env.cleanup()
  await deleteApp(app)
}
