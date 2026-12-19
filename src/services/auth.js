import { createUserWithEmailAndPassword, sendPasswordResetEmail } from 'firebase/auth'
import { clinical } from './connectionService'
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  setPersistence,
  browserSessionPersistence,
  browserLocalPersistence,
} from 'firebase/auth'
import { auth } from '../config/firebase'

export const watchSession = (receive, fail) => onAuthStateChanged(auth, receive, fail)
export async function login(email, password, shared = false) {
  await setPersistence(auth, shared ? browserSessionPersistence : browserLocalPersistence)
  return signInWithEmailAndPassword(auth, email.trim(), password)
}
export const logout = () => signOut(auth)
export const recover = (email) => sendPasswordResetEmail(auth, email.trim())
export async function register(email, password, shared) {
  await setPersistence(auth, shared ? browserSessionPersistence : browserLocalPersistence)
  await createUserWithEmailAndPassword(auth, email.trim(), password)
}
export const enroll = (name, role) => clinical('enroll', { name, role })
