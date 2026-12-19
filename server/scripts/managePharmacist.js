import 'dotenv/config';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb, hasAdminCredentials } from '../src/config/firebaseAdmin.js';

async function resolveUser(identifier) {
  if (identifier.includes('@')) {
    return adminAuth.getUserByEmail(identifier);
  }
  return adminAuth.getUser(identifier);
}

async function main() {
  if (!hasAdminCredentials || !adminAuth || !adminDb) {
    console.error(
      'Error: Firebase Admin service account credentials are required.\n' +
        'Set FIREBASE_SERVICE_ACCOUNT_PATH=./serviceAccountKey.json in server/.env.'
    );
    process.exit(1);
  }

  const [command, identifier, ...notesParts] = process.argv.slice(2);
  const notes = notesParts.join(' ').trim();

  if (!command || command === 'list') {
    const snap = await adminDb.collection('pharmacistApplications').get();
    if (snap.empty) {
      console.log('No pharmacist applications found.');
      return;
    }
    snap.forEach((doc) => {
      const data = doc.data();
      console.log(
        `- ${data.userId} | ${data.fullName} (${data.email}) | ${data.pharmacyName} | status: ${data.verificationStatus}`
      );
    });
    return;
  }

  if (!identifier) {
    console.error('Usage: node scripts/managePharmacist.js <list|approve|reject|suspend|make-admin> <email_or_uid> [notes]');
    process.exit(1);
  }

  const authUser = await resolveUser(identifier);
  const uid = authUser.uid;

  if (command === 'make-admin') {
    await adminAuth.setCustomUserClaims(uid, { role: 'admin', accountStatus: 'active' });
    await adminDb.collection('users').doc(uid).set(
      {
        role: 'admin',
        accountStatus: 'active',
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    console.log(`Promoted ${authUser.email} (${uid}) to admin.`);
    return;
  }

  const statusMap = {
    approve: 'approved',
    reject: 'rejected',
    suspend: 'suspended',
  };

  const targetStatus = statusMap[command];
  if (!targetStatus) {
    console.error(`Unknown command "${command}". Expected list, approve, reject, suspend, or make-admin.`);
    process.exit(1);
  }

  const batch = adminDb.batch();
  batch.update(adminDb.collection('users').doc(uid), {
    accountStatus: targetStatus,
    verificationStatus: targetStatus,
    reviewNotes: notes,
    updatedAt: FieldValue.serverTimestamp(),
  });
  batch.set(
    adminDb.collection('pharmacistApplications').doc(uid),
    {
      verificationStatus: targetStatus,
      reviewNotes: notes,
      reviewedBy: 'cli-administrator',
      reviewedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  await batch.commit();
  await adminAuth.setCustomUserClaims(uid, { role: 'pharmacist', accountStatus: targetStatus });
  console.log(`Pharmacist ${authUser.email} (${uid}) updated to "${targetStatus}".`);
}

main().catch((error) => {
  console.error('Command failed:', error.message);
  process.exit(1);
});
