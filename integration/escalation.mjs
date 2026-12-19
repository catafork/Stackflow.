import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { initializeApp, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { getAuth } from 'firebase-admin/auth'
import { chromium, expect as match } from '@playwright/test'
const expect = match.configure({ timeout: 25000 })
import { execute } from '../server/clinical.js'
import { processJob } from '../server/orchestration.js'
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099'
const app = initializeApp({ projectId: 'demo-medi' })
const db = getFirestore()
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
async function create(role) {
  const email = randomUUID() + '@example.test',
    password = randomUUID()
  const { uid } = await getAuth().createUser({ email, password })
  await db.doc('users/' + uid).set({ role, displayName: 'Demo ' + role, timeZone: 'Asia/Kathmandu' })
  return { uid, email, password }
}
async function login(person) {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } })
  page.setDefaultTimeout(12000)
  await page.goto('http://127.0.0.1:5174/login')
  await page.getByLabel('Email address').fill(person.email)
  await page.getByLabel('Password', { exact: true }).fill(person.password)
  await click(page, 'Sign in')
  return page
}
const call = (person, action, data) => execute(db, person.uid, action, data)
try {
  const patient = await create('patient'),
    family = await create('family'),
    pharmacist = await create('pharmacist')
  async function link(actor) {
    const { id } = await call(actor, 'request', await call(patient, 'code', { timeZone: 'Asia/Kathmandu' }))
    await call(patient, 'respond', { connectionId: id, status: 'approved', monitoring: true })
    return id
  }
  const connectionId = await link(pharmacist)
  await link(family)
  const id = randomUUID()
  await call(pharmacist, 'create', {
    connectionId,
    id,
    form: {
      medicine: 'Demo medicine',
      timeZone: 'Asia/Kathmandu',
      dosage: '1',
      unit: 'unit',
      quantity: 1,
      supplied: 1,
      frequency: 1,
      times: ['08:00'],
      start: '2090-01-01',
      end: '2090-01-01',
      meal: 'After meals',
    },
  })
  const ref = (await db.collection('medicationOccurrences').where('prescriptionId', '==', id).get()).docs[0]
    .ref
  const p = await login(patient)
  await p.getByRole('link', { name: 'Profile' }).click()
  await p.getByLabel(/Demo family/).check()
  await click(p, 'Save reminder settings')
  await p.getByText('Reminder settings saved.').waitFor()
  await p.close()
  const clock = Timestamp.fromMillis(Date.now() - 120000)
  await ref.update({ scheduledAt: clock, nextJobAt: clock })
  await processJob(db, ref)
  const reopened = await login(patient)
  const dialog = reopened.getByRole('dialog')
  await expect(dialog.getByText('Demo medicine')).toBeVisible({ timeout: 10000 })
  await click(dialog, 'Close')
  await reopened.reload()
  await expect(reopened.getByRole('button', { name: 'Respond' })).toBeVisible()
  await expect(reopened.getByRole('dialog')).toHaveCount(0)
  await ref.update({ nextJobAt: clock })
  await processJob(db, ref)
  await expect(reopened.getByRole('dialog')).toBeVisible({ timeout: 10000 })
  assert.equal((await ref.get()).get('followUps'), 1)
  await reopened.close()
  const f = await login(family)
  await f.getByLabel('Connected patients').waitFor()
  await ref.update({ 'reminderClock.deadline': Date.now() - 1000, nextJobAt: clock })
  await processJob(db, ref)
  await f.getByText('The scheduled medication reminder has not yet been confirmed.').waitFor()
  await f.getByLabel('Check-in note (optional)').fill('Calling now')
  await click(f, 'Acknowledge')
  await f.getByLabel('Check-in outcome (required)').fill('Contacted patient')
  await click(f, 'Mark resolved')
  await expect
    .poll(async () =>
      (await db.doc('assistanceRequests/' + (await ref.get()).get('escalationId')).get()).get('status'),
    )
    .toBe('resolved')
  assert.equal((await ref.get()).get('status'), 'unconfirmed')
  assert.equal(await f.evaluate(() => document.documentElement.scrollWidth), 360)
  console.log('PASS settings, background claim on reopen, refresh, live family case and separate resolution')
} finally {
  await browser.close()
  await deleteApp(app)
}
