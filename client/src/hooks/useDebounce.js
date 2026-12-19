import { useEffect, useMemo, useRef, useState } from 'react';
import { throttle } from '../utils/performance';

/**
 * Returns a debounced mirror of `value` after `delayMs` (default 350ms).
 * Keeps controlled text inputs 100% responsive (zero lost keystrokes) while
 * deferring expensive filtering, OCR text scans, or inline validation checks.
 * Immediately flushes empty values so clicking "Clear" feels instantaneous.
 */
export function useDebouncedValue(value, delayMs = 350) {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    if (value === '' || delayMs <= 0) {
      setDebounced(value);
      return undefined;
    }

    const timer = setTimeout(() => {
      setDebounced(value);
    }, delayMs);

    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}

/**
 * Returns a stable throttled callback whose underlying closure always reads
 * the latest props/state and automatically cancels pending trailing timers on unmount.
 */
export function useThrottledCallback(fn, intervalMs = 150, options) {
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const leading = options?.leading ?? true;
  const trailing = options?.trailing ?? true;

  const throttledFn = useMemo(
    () =>
      throttle(
        (...args) => fnRef.current?.(...args),
        intervalMs,
        { leading, trailing }
      ),
    [intervalMs, leading, trailing]
  );

  useEffect(() => () => throttledFn.cancel(), [throttledFn]);

  return throttledFn;
}
