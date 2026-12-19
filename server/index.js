import { createServer } from 'node:http'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { execute, Forbidden } from './clinical.js'
import { InputError } from '../src/utils/medicationScheduler.js'

const projectId = process.env.GCLOUD_PROJECT
if (!projectId) throw new Error('Set GCLOUD_PROJECT to your Firebase project ID.')
if (process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST) {
  if (!(
    projectId.startsWith('demo-') &&
    process.env.FIREBASE_AUTH_EMULATOR_HOST &&
    process.env.FIRESTORE_EMULATOR_HOST
  )) {
    throw new Error('Use both emulators with a demo project.')
  }
}
initializeApp({ projectId })
const db = getFirestore()
createServer(async (req, res) => {
  const reply = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  if (req.method !== 'POST' || req.url !== '/api/clinical') return reply(404, { error: 'Unknown endpoint.' })
  try {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1]
    if (!token) throw new Forbidden()
    const { uid } = await getAuth()
      .verifyIdToken(token, true)
      .catch(() => {
        throw new Forbidden()
      })
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > 180000) return reply(413, { error: 'Request too large.' })
      chunks.push(chunk)
    }
    const { action, ...data } = JSON.parse(Buffer.concat(chunks).toString())
    reply(200, await execute(db, uid, action, data))
  } catch (error) {
    if (error instanceof Forbidden)
      return reply(403, { error: 'Access denied. Check your account and patient approval.' })
    if (error instanceof InputError) return reply(400, { error: error.message })
    if (error instanceof SyntaxError) return reply(400, { error: 'Invalid request.' })
    console.error('Clinical operation failed', error.code ?? error.name)
    reply(503, { error: 'Service unavailable. Check the saved records before retrying.' })
  }
}).listen(8787, '127.0.0.1', () => console.log('Clinical API on 127.0.0.1:8787'))
