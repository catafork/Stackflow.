export const roles = ['pharmacist', 'patient', 'family']

export function dashboardPath(role) {
  return roles.includes(role) ? '/' + role : '/login'
}
