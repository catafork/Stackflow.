import { Check, Circle } from 'lucide-react';
import { evaluatePasswordStrength } from '../../utils/validation';

const CHECK_LABELS = [
  ['minLength', 'At least 8 characters'],
  ['uppercase', 'Uppercase letter (A-Z)'],
  ['lowercase', 'Lowercase letter (a-z)'],
  ['number', 'At least one number'],
  ['special', 'Special character (!@#$...)'],
];

export function PasswordStrengthMeter({ password }) {
  if (!password) return null;

  const { checks, score, label, color } = evaluatePasswordStrength(password);
  const percent = Math.round((score / 5) * 100);

  return (
    <div className="strength-box" aria-live="polite">
      <div className="flex-between text-sm">
        <span className="text-muted">Password strength</span>
        <strong style={{ color }}>{label}</strong>
      </div>
      <div className="strength-bar-track">
        <div
          className="strength-bar-fill"
          style={{ width: `${percent}%`, backgroundColor: color }}
        />
      </div>
      <div className="strength-checks">
        {CHECK_LABELS.map(([key, text]) => {
          const met = checks[key];
          return (
            <div key={key} className={`strength-check-item ${met ? 'met' : ''}`}>
              {met ? <Check size={14} /> : <Circle size={12} />}
              <span>{text}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
