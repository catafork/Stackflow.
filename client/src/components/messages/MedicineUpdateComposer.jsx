import { useEffect, useState } from 'react';
import { Bell, CalendarClock, Pill, ShieldAlert, X } from 'lucide-react';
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
    <div className="medicine-composer-panel" role="region" aria-label="Medicine update helper">
      <div className="flex-between" style={{ marginBottom: '0.6rem' }}>
        <div className="flex-row" style={{ gap: '0.4rem' }}>
          <Pill size={16} color="#0f766e" />
          <strong style={{ fontSize: '0.9rem' }}>Attach Medicine Care Update</strong>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onClose}
          aria-label="Close medicine update helper"
        >
          <X size={15} />
        </button>
      </div>

      <div className="medicine-type-pills mb-1">
        {UPDATE_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = selectedType === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              className={`tag-pill-btn ${active ? 'active' : ''}`}
              style={{ fontSize: '0.8rem', padding: '0.32rem 0.65rem' }}
              onClick={() => setSelectedType(opt.value)}
            >
              <Icon size={13} />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>

      <div className="form-grid-2" style={{ gap: '0.6rem', marginBottom: '0.6rem' }}>
        <div>
          <label className="label" htmlFor="chat-med-select" style={{ fontSize: '0.78rem' }}>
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
          <label className="label" htmlFor="chat-med-time" style={{ fontSize: '0.78rem' }}>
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

      <div className="flex-between" style={{ gap: '0.5rem' }}>
        <span className="text-muted" style={{ fontSize: '0.75rem' }}>
          Only the draft text &amp; medicine label you review are sent. Prescriptions are never shared automatically.
        </span>
        <button type="button" className="btn btn-primary btn-sm" onClick={handleInsert}>
          Insert Draft
        </button>
      </div>
    </div>
  );
}
