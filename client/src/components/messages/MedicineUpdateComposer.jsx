import { useEffect, useState } from 'react';
import { Bell, CalendarClock, Pill, ShieldAlert } from 'lucide-react';
import { subscribeToPatientMedicines } from '../../services/medicineService';
import { buildMedicineUpdateTemplate } from '../../utils/messageValidation';

const UPDATE_OPTIONS = [
  {
    value: 'medicine_reminder',
    label: 'Upcoming Reminder',
    icon: Bell,
    hint: 'Remind about an upcoming dose',
  },
  {
    value: 'schedule_update',
    label: 'Schedule Update',
    icon: CalendarClock,
    hint: 'Discuss a schedule change',
  },
  {
    value: 'missed_reminder',
    label: 'Missed Dose',
    icon: ShieldAlert,
    hint: 'Follow up on a missed reminder',
  },
  {
    value: 'care_update',
    label: 'Care Note',
    icon: Pill,
    hint: 'General care check-in',
  },
];

export function MedicineUpdateComposer({
  currentUid,
  selectedContact,
  onApply,
  onClose,
}) {
  const [selectedType, setSelectedType] = useState('medicine_reminder');
  const [myMedicines, setMyMedicines] = useState([]);
  const [peerMedicines, setPeerMedicines] = useState([]);
  const [selectedMedKey, setSelectedMedKey] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');

  useEffect(() => {
    if (!currentUid) return undefined;
    const unsub = subscribeToPatientMedicines(currentUid, setMyMedicines, () => {});
    return () => unsub();
  }, [currentUid]);

  useEffect(() => {
    if (!selectedContact?.peerUid || !selectedContact?.canViewPeerMedicines) {
      setPeerMedicines([]);
      return undefined;
    }
    const unsub = subscribeToPatientMedicines(
      selectedContact.peerUid,
      setPeerMedicines,
      () => {}
    );
    return () => unsub();
  }, [selectedContact?.peerUid, selectedContact?.canViewPeerMedicines]);

  const selectableMeds = [
    ...peerMedicines
      .filter((m) => m.status === 'active')
      .map((m) => ({
        key: `peer:${m.docId || m.medicineId}`,
        label: `${m.medicineName} (${m.strength}) — ${selectedContact?.name}`,
        medicineName: `${m.medicineName} (${m.strength})`,
      })),
    ...myMedicines
      .filter((m) => m.status === 'active')
      .map((m) => ({
        key: `self:${m.docId || m.medicineId}`,
        label: `${m.medicineName} (${m.strength}) — My Medicine`,
        medicineName: `${m.medicineName} (${m.strength})`,
      })),
  ];

  const handleInsert = () => {
    const picked = selectableMeds.find((m) => m.key === selectedMedKey);
    const medicineName = picked?.medicineName || '';
    const templateText = buildMedicineUpdateTemplate({
      messageType: selectedType,
      medicineName,
      scheduledTime: scheduledTime.trim(),
    });

    onApply({
      messageType: selectedType,
      text: templateText,
      medicineContext: medicineName
        ? {
            medicineName,
            scheduledTime: scheduledTime.trim(),
            dosageNote: '',
          }
        : null,
    });
  };

  return (
    <div className="form-stack" role="region" aria-label="Medicine update helper">
      <div>
        <div className="label" style={{ marginBottom: '0.45rem' }}>
          Update Type
        </div>
        <div className="medicine-type-pills">
          {UPDATE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = selectedType === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                className={`tag-pill-btn ${active ? 'active' : ''}`}
                style={{ fontSize: '0.84rem', padding: '0.4rem 0.78rem' }}
                onClick={() => setSelectedType(opt.value)}
              >
                <Icon size={14} />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="form-grid-2">
        <div>
          <label className="label" htmlFor="chat-med-select">
            Medicine (Optional)
          </label>
          <select
            id="chat-med-select"
            className="input"
            value={selectedMedKey}
            onChange={(e) => setSelectedMedKey(e.target.value)}
          >
            <option value="">General / not tied to a specific medicine</option>
            {selectableMeds.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="chat-med-time">
            Scheduled Time (Optional)
          </label>
          <input
            id="chat-med-time"
            type="text"
            className="input"
            placeholder="e.g., 8:00 PM"
            maxLength={30}
            value={scheduledTime}
            onChange={(e) => setScheduledTime(e.target.value)}
          />
        </div>
      </div>

      <p className="text-muted text-sm" style={{ margin: 0 }}>
        Only the draft text and medicine label you review will be sent. Prescriptions and clinical
        records are never shared automatically.
      </p>

      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" onClick={handleInsert}>
          Insert Draft
        </button>
      </div>
    </div>
  );
}
