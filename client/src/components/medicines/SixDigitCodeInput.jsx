import { useRef } from 'react';

/**
 * Accessible 6-digit numeric access code input with auto-advance,
 * backspace navigation, and full 6-digit paste support.
 */
export function SixDigitCodeInput({
  value = '',
  onChange,
  onComplete,
  disabled = false,
  ariaLabelPrefix = 'Access code digit',
}) {
  const inputRefs = useRef([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || '');

  const emit = (nextStr) => {
    const clean = nextStr.replace(/\D/g, '').slice(0, 6);
    onChange?.(clean);
    if (clean.length === 6) {
      onComplete?.(clean);
    }
  };

  const handleDigitChange = (idx, raw) => {
    const onlyDigits = String(raw || '').replace(/\D/g, '');
    if (!onlyDigits) {
      const arr = [...digits];
      arr[idx] = '';
      emit(arr.join(''));
      return;
    }

    // Handle pasting or fast autofill of multiple digits into one box
    if (onlyDigits.length > 1) {
      const arr = [...digits];
      for (let k = 0; k < onlyDigits.length && idx + k < 6; k += 1) {
        arr[idx + k] = onlyDigits[k];
      }
      const nextVal = arr.join('');
      emit(nextVal);
      const focusIdx = Math.min(5, idx + onlyDigits.length);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const arr = [...digits];
    arr[idx] = onlyDigits;
    emit(arr.join(''));
    if (idx < 5) {
      inputRefs.current[idx + 1]?.focus();
    }
  };

  const handleKeyDown = (idx, e) => {
    if (e.key === 'Backspace') {
      if (digits[idx]) {
        const arr = [...digits];
        arr[idx] = '';
        emit(arr.join(''));
      } else if (idx > 0) {
        const arr = [...digits];
        arr[idx - 1] = '';
        emit(arr.join(''));
        inputRefs.current[idx - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      inputRefs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowRight' && idx < 5) {
      inputRefs.current[idx + 1]?.focus();
    }
  };

  const handlePaste = (e) => {
    const pasted = e.clipboardData?.getData('text') || '';
    const onlyDigits = pasted.replace(/\D/g, '').slice(0, 6);
    if (!onlyDigits) return;
    e.preventDefault();
    emit(onlyDigits);
    const focusIdx = Math.min(5, onlyDigits.length);
    inputRefs.current[focusIdx]?.focus();
  };

  return (
    <div className="six-digit-grid" role="group" aria-label="6-digit medicine access code">
      {digits.map((digit, idx) => (
        <input
          key={idx}
          ref={(el) => {
            inputRefs.current[idx] = el;
          }}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={idx === 0 ? 'one-time-code' : 'off'}
          maxLength={6}
          className="six-digit-box"
          value={digit}
          disabled={disabled}
          aria-label={`${ariaLabelPrefix} ${idx + 1}`}
          onChange={(e) => handleDigitChange(idx, e.target.value)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          onPaste={handlePaste}
        />
      ))}
    </div>
  );
}
