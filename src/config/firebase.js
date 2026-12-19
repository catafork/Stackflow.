import { initializeApp } from 'firebase/app'
import { getAuth, connectAuthEmulator } from 'firebase/auth'
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore'

const env = import.meta.env
const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
}
export const missing = Object.keys(config).filter(key => !config[key]?.trim())
const app = missing.length ? null : initializeApp({
  ...config,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
})
export const auth = app && getAuth(app)
export const db = app && getFirestore(app)
if (app && import.meta.env.DEV && env.VITE_USE_EMULATORS === 'true') {
  if (!config.projectId.startsWith('demo-')) throw new Error('Emulators require a demo project')
  connectAuthEmulator(auth, 'http://127.0.0.1:9099')
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
}
