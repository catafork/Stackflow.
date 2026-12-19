import {runRefills} from './inventory.js'
import { initializeApp, deleteApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { setTimeout as wait } from 'node:timers/promises'
import { runDue, backfill } from './orchestration.js'

// This CLI cannot be pointed at a live project.
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
const app = initializeApp({ projectId: 'demo-medi' })
const db = getFirestore(app)
try {
  if (process.argv.includes('--backfill')) {
    while ((await backfill(db)) === 100) await wait(100)
    console.log('Local migration complete')
  } else {
    const once = process.argv.includes('--once')
    do {
      try {
        const result = await runDue(db)
        await runRefills(db)
        if (result.scanned || once) console.log(result)
        if (once && result.failed) process.exitCode = 1
        if (!once) await wait(result.scanned === 32 ? 200 : 5000)
      } catch (error) {
        console.error('Cannot process queue', error.code || error.name)
        if (once) process.exitCode = 1
        else await wait(10000)
      }
    } while (!once)
  }
} finally {
  await deleteApp(app)
}
