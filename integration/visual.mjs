import { chromium, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { getAuth } from 'firebase-admin/auth'
import { initializeApp, deleteApp } from 'firebase-admin/app'
import { execute } from '../server/clinical.js'
import { Temporal } from '@js-temporal/polyfill'
import { mkdir } from 'node:fs/promises'
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099'
const app = initializeApp({ projectId: 'demo-medi' })
const db = getFirestore()
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
const stage = process.argv[2] || 'all'
const base = 'http://127.0.0.1:5174'
const folder = 'qa-screens'
await mkdir(folder, { recursive: true })
const errors = []
const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
async function inspect(p, screen) {
  await p.evaluate(() => document.fonts.ready)
  for (const width of [320, 360, 375, 390, 430, 667, 768, 1024, 1440]) {
    await p.setViewportSize({ width, height: width === 667 ? 320 : width < 600 ? 800 : 940 })
    await p.waitForTimeout(215)
    const issues = await p.evaluate(() => {
      const root = document.documentElement
      const bad = [...document.querySelectorAll('button,h1,h2,h3,dialog,main,section,select,table')].filter(
        (n) => n.clientWidth && n.scrollWidth > n.clientWidth + 3 && getComputedStyle(n).overflowX !== 'auto',
      )
      return [
        root.scrollWidth,
        ...bad.map((n) => n.tagName + '.' + n.className + ':' + n.scrollWidth + '/' + n.clientWidth),
      ]
    })
    if (issues[0] > width || issues.length > 1) errors.push([screen, width, issues])
    if ([360, 1440].includes(width))
      await p.screenshot({
        path: folder + '/' + screen + '-' + width + '.png',
        fullPage: !['alarm', 'dialog', 'case', 'inbox'].includes(screen),
      })
  }
  console.log('Rendered', screen)
}
const page = async () => {
  const p = await browser.newPage()
  p.on('pageerror', (err) => errors.push(err.message))
  p.setDefaultTimeout(10000)
  return p
}
async function login(person, checkLoading = false) {
  const p = await page()
  let release
  if (checkLoading) {
    const ready = new Promise((resolve) => {
      release = resolve
    })
    await p.route('**/pages/PatientDashboard.jsx*', async (route) => {
      await ready
      await route.continue()
    })
  }
  await p.goto(base + '/login')
  await p.getByLabel('Email address').fill(person.email)
  await p.getByLabel('Password', { exact: true }).fill(person.password)
  await click(p, 'Sign in')
  await p.waitForURL('**/' + person.role)
  if (checkLoading) {
    // A router transition can retain the previous screen. Cold loads show Suspense.
    await p.reload({ waitUntil: 'domcontentloaded' })
    await p.locator('.skeleton').first().waitFor()
    await inspect(p, 'loading')
    release()
  }
  await p.locator('main h1').first().waitFor()
  return p
}
async function account(role, displayName) {
  const email = randomUUID() + '@example.test',
    password = randomUUID()
  const { uid } = await getAuth().createUser({ email, password })
  await db.doc('users/' + uid).set({ role, displayName, timeZone: 'Asia/Kathmandu' })
  return { uid, role, email, password }
}
try {
  if (['auth', 'all'].includes(stage)) {
    const p = await page()
    for (const route of ['', 'login', 'recover', 'register']) {
      await p.goto(base + '/' + route)
      await p.locator('h1').waitFor()
      await inspect(p, route || 'home')
    }
    const email = randomUUID() + '@example.test'
    await p.getByLabel('Full name').fill('Test enrollee')
    await p.getByLabel('Requested role').selectOption('pharmacist')
    await p.getByLabel('Email address').fill(email)
    await p.getByLabel('Password', { exact: true }).fill(randomUUID())
    await click(p, 'Create account')
    await p.getByText('Request received').waitFor()
    const { uid } = await getAuth().getUserByEmail(email)
    expect((await db.doc('users/' + uid).get()).exists).toBe(false)
    expect((await db.doc('enrollmentRequests/' + uid).get()).get('requestedRole')).toBe('pharmacist')
    await p.close()
  }
  if (stage !== 'auth') {
    const pharmacist = await account('pharmacist', 'Nisha Shah'),
      patient = await account('patient', 'Maya Gurung'),
      family = await account('family', 'Aarav Gurung')
    const zone = 'Asia/Kathmandu'
    const call = (actor, action, data) => execute(db, actor.uid, action, data)
    async function connect(member) {
      const { id } = await call(member, 'request', {
        ...(await call(patient, 'code', { timeZone: zone })),
        relationship: 'Parent',
      })
      await call(patient, 'respond', { connectionId: id, status: 'approved', monitoring: true })
      return id
    }
    if (stage === 'all' || stage === 'patient') {
      const empty = await login(patient, true)
      await empty.getByText('No upcoming reminder.').waitFor()
      await inspect(empty, 'empty')
      await empty.getByRole('link', { name: 'Connect a pharmacist or family member' }).click()
      await expect(empty.locator('#connections')).toBeInViewport()
      await empty.close()
    }
    const connectionId = await connect(pharmacist)
    await connect(family)
    const now = Temporal.Now.zonedDateTimeISO(zone),
      day = now.toPlainDate()
    const ids = []
    for (const [i, medicine] of ['Test medicine A', 'Test medicine B', 'Test medicine C'].entries()) {
      const id = randomUUID()
      const time = now.add({ minutes: 60 + 60 * i })
      await call(pharmacist, 'create', {
        connectionId,
        id,
        form: {
          medicine,
          dosage: '1',
          unit: 'unit',
          quantity: '1',
          supplied: '30',
          frequency: 1,
          times: [time.toPlainTime().toString({ smallestUnit: 'minute' })],
          start: day.toString(),
          end: day.add({ days: 10 + i }).toString(),
          meal: 'After meals',
          instructions: 'Example instructions for interface testing only.',
          timeZone: zone,
        },
      })
      const ref = db.collection('medicationOccurrences').doc()
      ids.push(ref.id)
      const stamp = Timestamp.fromMillis(Date.now() - (4 - i) * 3600000)
      await ref.set({
        id: ref.id,
        patientId: patient.uid,
        pharmacistId: pharmacist.uid,
        connectionId,
        prescriptionId: id,
        version: 1,
        scheduledAt: stamp,
        status: ['taken', 'skipped', 'unconfirmed'][i],
        responseAt: i < 2 ? stamp : null,
        createdAt: stamp,
        updatedAt: stamp,
      })
    }
    if (['pharmacy', 'all'].includes(stage)) {
      const p = await login(pharmacist)
      await p.getByText('Test medicine A', { exact: true }).first().waitFor()
      await inspect(p, 'pharmacy')
      await click(p, 'Notifications')
      await p
        .getByText(/approved ·/)
        .first()
        .waitFor()
      await inspect(p, 'pharmacyInbox')
      await p.keyboard.press('Escape')
      await click(p, 'patients')
      await inspect(p, 'directory')
      await click(p, 'View medications')
      await inspect(p, 'medications')
      await click(p, 'New schedule')
      await inspect(p, 'form')
      await p.setViewportSize({ width: 320, height: 568 })
      await click(p, 'Continue')
      await p.getByLabel('Medicine name').fill('Draft')
      await p.setViewportSize({ width: 320, height: 300 })
      await p.getByLabel('Dosage unit').focus()
      await expect(p.getByLabel('Dosage unit')).toBeInViewport()
      await click(p, 'Cancel')
      await click(p, 'Keep editing')
      await expect(p.getByLabel('Medicine name')).toHaveValue('Draft')
      await p.close()
    }
    if (['patient', 'all'].includes(stage)) {
      const p = await login(patient)
      await p.locator('#today').waitFor()
      await inspect(p, 'patient')
      await click(p, 'Notifications')
      await p.getByRole('dialog').getByText('Test medicine A').waitFor()
      await inspect(p, 'patientInbox')
      await p.keyboard.press('Escape')
      const prior = day.subtract({ days: 2 }).toString()
      await db
        .doc('medicationOccurrences/' + ids[0])
        .update({ scheduledAt: Timestamp.fromMillis(now.subtract({ days: 2 }).epochMilliseconds) })
      await p.getByLabel('History date').fill(prior)
      await expect(p.locator('#history')).toContainText('Test medicine A')
      await p.getByLabel('History date').fill(day.toString())
      await click(p, 'Larger text')
      await inspect(p, 'large')
      await p.setViewportSize({ width: 360, height: 740 })
      await click(p, 'Medicines')
      await inspect(p, 'medicineHistory')
      await p.setViewportSize({ width: 360, height: 740 })
      await click(p, 'Family')
      await inspect(p, 'consent')
      await p.setViewportSize({ width: 360, height: 740 })
      await click(p, 'Home')
      await click(p, 'Larger text')
      await p.getByRole('link', { name: 'Profile', exact: true }).click()
      await p.getByLabel(/Language/).selectOption('ne')
      await p.getByRole('link', { name: 'गृह' }).click()
      await p.getByText('अर्को सम्झना').waitFor()
      await p.getByRole('link', { name: 'प्रोफाइल' }).click()
      await p.getByLabel(/Language/).selectOption('en')
      await p.getByRole('link', { name: 'Home', exact: true }).click()
      await p.locator('#today').waitFor()
      await db
        .doc('medicationOccurrences/' + ids[2])
        .update({ status: 'scheduled', scheduledAt: Timestamp.fromMillis(Date.now() - 2000) })
      await p.getByRole('dialog').waitFor()
      await inspect(p, 'alarm')
      await click(p.getByRole('dialog'), 'Taken')
      await p.getByRole('dialog').waitFor({ state: 'hidden' })
      await p.close()
    }
    if (['family', 'all'].includes(stage)) {
      await call(patient, 'help', { occurrenceId: ids[0], message: 'Please call when you are free.' })
      const p = await login(family)
      await p.getByRole('button', { name: 'Help (1)', exact: true }).waitFor()
      await inspect(p, 'family')
      await click(p, 'Reports')
      await inspect(p, 'reports')
      await click(p, 'Help (1)')
      await inspect(p, 'cases')
      await click(p, 'Case details')
      await inspect(p, 'case')
      await p.keyboard.press('Escape')
      await click(p, 'Notifications')
      await inspect(p, 'inbox')
      await p.keyboard.press('Escape')
      for (const section of ['Timeline', 'Circle', 'Prescriptions', 'Connections']) {
        await click(p, section)
        await inspect(p, section)
      }
      await p.locator('.account-menu summary').click()
      await p.getByRole('link', { name: 'Account', exact: true }).click()
      await p.getByRole('heading', { name: 'Account' }).waitFor()
      await inspect(p, 'account')
      await p.close()
    }
  }
  expect(errors).toEqual([])
} finally {
  await browser.close()
  await deleteApp(app)
}
