import { auth } from '../firebase/firebaseConfig';
import { apiService } from './apiService';
import { ensureFreshVerifiedToken } from './authService';

async function getVerifiedToken() {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to continue.');
  }
  await ensureFreshVerifiedToken(user).catch(() => {});
  return user.getIdToken();
}

export async function fetchMyPharmacistLists() {
  const token = await getVerifiedToken();
  return apiService.listPharmacistMedicineLists(token);
}

export async function createMyPharmacistList(payload) {
  const token = await getVerifiedToken();
  return apiService.createPharmacistMedicineList(token, payload);
}

export async function updateMyPharmacistList(listId, payload) {
  const token = await getVerifiedToken();
  return apiService.updatePharmacistMedicineList(token, listId, payload);
}

export async function deleteMyPharmacistList(listId) {
  const token = await getVerifiedToken();
  return apiService.deletePharmacistMedicineList(token, listId);
}

export async function fetchShareCredentialsForList(listId) {
  const token = await getVerifiedToken();
  return apiService.getPharmacistListShare(token, listId);
}

export async function generateShareCredentialsForList(listId, { expiryHours = 168 } = {}) {
  const token = await getVerifiedToken();
  return apiService.generatePharmacistListShare(token, listId, { expiryHours });
}

export async function revokeShareCredentialsForList(listId) {
  const token = await getVerifiedToken();
  return apiService.revokePharmacistListShare(token, listId);
}

export async function resolveSharedMedicineList({ code = '', token: qrToken = '' }) {
  const idToken = await getVerifiedToken();
  return apiService.resolveMedicineImportCode(idToken, {
    code: code ? String(code).trim() : undefined,
    token: qrToken ? String(qrToken).trim() : undefined,
  });
}
