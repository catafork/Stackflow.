const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api';

async function request(path, { method = 'GET', token = null, body = null } = {}) {
  const headers = {
    'Content-Type': 'application/json',
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Request failed with status ${response.status}`);
    error.status = response.status;
    error.code = data.code;
    error.details = data.errors;
    throw error;
  }

  return data;
}

export const apiService = {
  getHealth: () => request('/health'),
  getSession: (token) => request('/auth/session', { token }),
  getSecuritySummary: (token) => request('/auth/security-summary', { token }),
  redeemCareInvite: (token, payload) =>
    request('/connections/redeem', { method: 'POST', token, body: payload }),
  listPatients: (token) => request('/patients', { token }),
  createPatient: (token, payload) =>
    request('/patients', { method: 'POST', token, body: payload }),
  getPatient: (token, patientId) => request(`/patients/${patientId}`, { token }),
  updatePatient: (token, patientId, payload) =>
    request(`/patients/${patientId}`, { method: 'PATCH', token, body: payload }),
  updatePatientStatus: (token, patientId, status) =>
    request(`/patients/${patientId}/status`, { method: 'PATCH', token, body: { status } }),
  reassignPatient: (token, patientId, payload) =>
    request(`/patients/${patientId}/reassign`, { method: 'POST', token, body: payload }),
  listMedicines: (token) => request('/medicines', { token }),
  createMedicine: (token, payload) =>
    request('/medicines', { method: 'POST', token, body: payload }),
  updateMedicine: (token, medicineId, payload) =>
    request(`/medicines/${medicineId}`, { method: 'PATCH', token, body: payload }),
  updateMedicineStatus: (token, medicineId, payload) =>
    request(`/medicines/${medicineId}/status`, { method: 'PATCH', token, body: payload }),
  createSchedule: (token, medicineId, payload) =>
    request(`/medicines/${medicineId}/schedules`, { method: 'POST', token, body: payload }),
  updateSchedule: (token, scheduleId, payload) =>
    request(`/medicines/schedules/${scheduleId}`, { method: 'PATCH', token, body: payload }),
  listAuditLogs: (token) => request('/medicines/audit/logs', { token }),
  revokeOtherSessions: (token) =>
    request('/users/revoke-sessions', { method: 'POST', token }),
  listEmergencyContacts: (token, ownerId = '') =>
    request(`/emergency/contacts${ownerId ? `?ownerId=${encodeURIComponent(ownerId)}` : ''}`, {
      token,
    }),
  getAiStatus: (token) => request('/ai/status', { token }),
  analyzeMedicalReport: (token, payload) =>
    request('/ai/medical-reports/analyze', { method: 'POST', token, body: payload }),
  extractMedicineFromImage: (token, payload) =>
    request('/ai/medicines/extract', { method: 'POST', token, body: payload }),
  deleteMedicalReportOnServer: (token, reportId) =>
    request(`/medical-reports/${encodeURIComponent(reportId)}`, { method: 'DELETE', token }),
  deleteAccountOnServer: (token) =>
    request('/users/account', { method: 'DELETE', token }),
  getCallIceServers: (token) => request('/calls/ice-servers', { token }),
  notifyIncomingCall: (token, payload) =>
    request('/calls/notify', { method: 'POST', token, body: payload }),
  cleanupCallSignaling: (token, callId) =>
    request(`/calls/${encodeURIComponent(callId)}/cleanup`, { method: 'POST', token }),
  listPharmacistMedicineLists: (token) => request('/pharmacist-lists', { token }),
  createPharmacistMedicineList: (token, payload) =>
    request('/pharmacist-lists', { method: 'POST', token, body: payload }),
  updatePharmacistMedicineList: (token, listId, payload) =>
    request(`/pharmacist-lists/${encodeURIComponent(listId)}`, {
      method: 'PATCH',
      token,
      body: payload,
    }),
  deletePharmacistMedicineList: (token, listId) =>
    request(`/pharmacist-lists/${encodeURIComponent(listId)}`, {
      method: 'DELETE',
      token,
    }),
  getPharmacistListShare: (token, listId) =>
    request(`/pharmacist-lists/${encodeURIComponent(listId)}/share`, { token }),
  generatePharmacistListShare: (token, listId, payload = {}) =>
    request(`/pharmacist-lists/${encodeURIComponent(listId)}/share`, {
      method: 'POST',
      token,
      body: payload,
    }),
  revokePharmacistListShare: (token, listId) =>
    request(`/pharmacist-lists/${encodeURIComponent(listId)}/revoke`, {
      method: 'POST',
      token,
    }),
  resolveMedicineImportCode: (token, payload) =>
    request('/pharmacist-lists/import/resolve', {
      method: 'POST',
      token,
      body: payload,
    }),
};
