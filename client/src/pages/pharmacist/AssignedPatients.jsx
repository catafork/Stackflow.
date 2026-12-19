import { PatientManagement } from './PatientManagement';

/**
 * Reuses Category 2 PatientManagement cleanly without duplicating patient workflows.
 */
export function AssignedPatients() {
  return <PatientManagement />;
}
