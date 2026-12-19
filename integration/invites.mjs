import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { initializeApp, deleteApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { getAuth } from 'firebase-admin/auth'
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing'
import { doc, getDocFromServer, setDoc } from 'firebase/firestore'
import { chromium, expect } from '@playwright/test'
import { execute } from '../server/clinical.js'
import { digest } from '../server/invitations.js'

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099'
const projectId = 'demo-medi'
const app = initializeApp({ projectId })
const db = getFirestore()
const env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8080 } })
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
const errors = []
const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
const dialog = (p) => p.getByRole('dialog')
async function account(role, width) {
  const email = randomUUID() + '@example.test',
    password = randomUUID()
  const { uid } = await getAuth().createUser({ email, password })
  await db.doc('users/' + uid).set({ role, displayName: 'Test ' + role, timeZone: 'Asia/Kathmandu' })
  const actor = { uid, client: env.authenticatedContext(uid).firestore() }
  if (width) {
    const page = await browser.newPage({ viewport: { width, height: 740 } })
    page.setDefaultTimeout(10000)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto('http://127.0.0.1:5174/login')
    await page.getByLabel('Email address').fill(email)
    await page.getByLabel('Password', { exact: true }).fill(password)
    await click(page, 'Sign in')
    await page.waitForURL('**/' + role)
    actor.page = page
  }
  return actor
}
const call = (actor, action, data) => execute(db, actor.uid, action, data)
const read = async (path) => (await db.doc(path).get()).data()
const preview = (actor, secret) => call(actor, 'reviewInvite', { secret })
const redeem = (actor, secret, info) => call(actor, 'redeemInvite', { ...info, secret })
const issue = (actor, type, options = {}) => call(actor, 'issueInvite', { type, ...options })
const image = async (page) => {
  const img = dialog(page).getByAltText('Single-use invitation QR')
  await img.waitFor()
  const src = await img.getAttribute('src')
  return { name: 'scan.png', mimeType: 'image/png', buffer: Buffer.from(src.split(',')[1], 'base64') }
}
const scan = async (page, file) => {
  await click(page, 'Scan or enter invitation')
  await dialog(page).getByLabel('Choose QR image').setInputFiles(file)
}
const fits = async (page) => {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        [...document.querySelectorAll('dialog[open]')].every((n) => n.scrollWidth <= n.clientWidth + 1),
    ),
  ).toBe(true)
}
try {
  const a = await account('pharmacist', 360),
    p = await account('patient', 320),
    f = await account('family', 360),
    other = await account('patient')
  const pharm = a.page,
    patient = p.page,
    family = f.page
  await click(pharm, 'Patients')
  await click(pharm, 'Invite patient')
  const qr = await image(pharm)
  await fits(pharm)
  await click(pharm, 'Done')
  await click(patient, 'Family')
  // Feed the real QR into a browser MediaStream without accessing a physical camera.
  await patient.evaluate(
    async (source) => {
      const image = new Image()
      image.src = source
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 300
      canvas.getContext('2d').drawImage(image, 0, 0)
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = canvas.captureStream(8)
        window.scanTrack = stream.getVideoTracks()[0]
        setTimeout(() => canvas.getContext('2d').drawImage(image, 0, 0), 120)
        return stream
      }
    },
    'data:image/png;base64,' + qr.buffer.toString('base64'),
  )
  await click(patient, 'Scan or enter invitation')
  await click(dialog(patient), 'Scan QR')
  await expect(dialog(patient).getByText(/Test pharmacist/)).toBeVisible()
  await fits(patient)
  assert.equal(await patient.evaluate(() => window.scanTrack.readyState), 'ended')
  await click(patient, 'Approve pharmacist')
  await patient.getByText('Pharmacist connected.').waitFor()
  const links = await db.collection('connections').where('patientId', '==', p.uid).get()
  assert.equal(links.size, 1)
  const connectionId = links.docs[0].id
  const grant = links.docs[0].get('grantId')
  await click(pharm, 'View medications')
  await click(pharm, 'New schedule')
  await click(pharm, 'Continue')
  await pharm.getByLabel('Medicine name').fill('Sample QR medicine')
  await pharm.getByLabel('Dosage unit').fill('unit')
  await pharm.getByLabel('Prescribed dosage').fill('1')
  await pharm.getByLabel('Meal instructions').selectOption('After meals')
  await click(pharm, 'Continue')
  await pharm.getByLabel('Treatment start').fill('2090-01-01')
  await pharm.getByLabel('Treatment end').fill('2090-01-02')
  await pharm.getByLabel('Time 1', { exact: true }).fill('10:00')
  await click(pharm, 'Continue')
  await pharm.getByLabel('Quantity supplied').fill('2')
  await pharm.getByLabel('Quantity per scheduled dose').fill('1')
  await pharm.getByLabel('Additional prescription instructions').fill('Fictional test instructions')
  await click(pharm, 'Preview schedule')
  await click(pharm, 'Create activation QR')
  const activation = await image(pharm)
  const code = (await dialog(pharm).locator('output').innerText()).replaceAll(' ', '')
  const { invitationId: id } = await read('invitationKeys/' + digest(code))
  const path = 'invitations/' + id,
    rx = 'prescriptions/' + id
  assert.ok(!JSON.stringify(await read(path)).includes(code))
  await assertFails(getDocFromServer(doc(p.client, path)))
  await assertFails(getDocFromServer(doc(env.unauthenticatedContext().firestore(), path)))
  await assertFails(setDoc(doc(a.client, path), { status: 'active' }))
  await assert.rejects(preview(other, code))
  await assert.rejects(preview(f, code))
  await click(pharm, 'Done')
  await click(patient, 'Medicines')
  await scan(patient, activation)
  await dialog(patient).getByText('Fictional test instructions').waitFor()
  await fits(patient)
  assert.equal(await read(rx), undefined)
  await click(patient, 'Activate prescription')
  await patient.getByText('Prescription activated.').waitFor()
  const saved = await read(rx)
  assert.equal(saved.pharmacistId, a.uid)
  assert.equal(saved.patientId, p.uid)
  assert.equal((await read('connections/' + connectionId)).grantId, grant)
  assert.equal((await read(path)).status, 'redeemed')
  assert.equal((await read(path)).draft, undefined)
  const doses = await db.collection('medicationOccurrences').where('prescriptionId', '==', id).get()
  assert.equal(doses.size, 2)
  assert.ok(doses.docs.every((d) => d.get('jobState') === 'queued'))
  assert.ok(await read('prescriptionHistory/' + id + '-1'))
  await assert.rejects(preview(p, code))
  await click(patient, 'Family')
  await click(patient, 'Invite family')
  const familyCode = await dialog(patient).locator('output').innerText()
  await click(patient, 'Done')
  await click(family, 'Scan or enter invitation')
  await dialog(family).getByLabel('10-character invitation code').fill(familyCode.toLowerCase())
  await click(family, 'Review code')
  await click(family, 'Send connection request')
  await family.getByText('Request sent. Waiting for patient approval.').waitFor()
  await assertFails(getDocFromServer(doc(f.client, rx)))
  await click(patient, 'Approve')
  await click(patient, 'Confirm')
  await family.getByLabel('Connected patients').waitFor()
  await assertSucceeds(getDocFromServer(doc(f.client, rx)))
  const form = { ...saved, medicine: 'Concurrent fixture' }
  const inv = await issue(a, 'activation', { form, connectionId })
  const info = await preview(p, inv.token)
  await assert.rejects(redeem(p, inv.code, { ...info, type: 'family' }))
  await assert.rejects(redeem(p, inv.code, { ...info, ticket: 'bad' }))
  const results = await Promise.allSettled([redeem(p, inv.token, info), redeem(p, inv.code, info)])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  const stale = await issue(a, 'activation', { form, connectionId })
  const old = await preview(p, stale.code)
  await call(p, 'respond', { connectionId, status: 'revoked' })
  await assert.rejects(redeem(p, stale.token, old))
  assert.equal(await read('prescriptions/' + stale.id), undefined)
  assert.ok((await call(a, 'listInvites', {})).active.some((item) => item.id === stale.id))
  await assert.rejects(call(p, 'revokeInvite', { id: stale.id }))
  await call(a, 'revokeInvite', { id: stale.id })
  assert.equal((await read('invitations/' + stale.id)).status, 'revoked')
  await assert.rejects(preview(p, stale.token))
  const expired = await issue(p, 'family')
  await db.doc('invitations/' + expired.id).update({ expiresAt: Timestamp.fromMillis(1) })
  await assert.rejects(preview(f, expired.code))
  assert.equal((await read('invitations/' + expired.id)).status, 'expired')
  await assert.rejects(issue(f, 'pharmacy'))
  await assert.rejects(issue(p, ['family']))
  const cancelled = await issue(a, 'pharmacy')
  await pharm.getByRole('link', { name: 'Profile' }).click()
  await click(pharm, 'Check active invitations')
  await click(pharm, 'Revoke invitation')
  await pharm.getByText('Invitation revoked.').waitFor()
  assert.equal((await read('invitations/' + cancelled.id)).status, 'revoked')
  for (let i = 0; i < 12; i++) await assert.rejects(preview(other, '2222222222'))
  await assert.rejects(preview(other, '3333333333'), /Too many attempts/)
  assert.deepEqual(errors, [])
  console.log(
    'PASS three invitation workflows, image QR decoding, mobile layouts, review, atomic activation, consent, isolation, replay, expiry, revocation and throttling',
  )
} catch (error) {
  for (const c of browser.contexts())
    for (const page of c.pages()) console.error(await page.locator('h1,h2,[role=alert]').allTextContents())
  console.error(errors)
  throw error
} finally {
  await browser.close()
  await env.cleanup()
  await deleteApp(app)
}
