import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDebouncedValue, useThrottledCallback } from '../hooks/useDebounce';
import { debounce, throttle } from '../utils/performance';
import {
  clearRequestCache,
  dedupeCachedRequest,
  invalidateCachePrefix,
} from '../utils/requestCache';

function DebouncedSearchHarness({ delayMs = 300 }) {
  const [query, setQuery] = useState('');
  const debounced = useDebouncedValue(query, delayMs);
  return (
    <div>
      <input
        aria-label="Search harness"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <output data-testid="raw-val">{query}</output>
      <output data-testid="debounced-val">{debounced}</output>
    </div>
  );
}

function ThrottledScrollHarness({ onTick, intervalMs = 150 }) {
  const throttled = useThrottledCallback(onTick, intervalMs);
  return (
    <button type="button" onClick={() => throttled('event')}>
      Trigger
    </button>
  );
}

describe('Performance Optimization: Debounce, Throttle & Request Deduplication Cache', () => {
  afterEach(() => {
    vi.useRealTimers();
    clearRequestCache();
  });

  it('debounces rapid calls into a single execution and supports cancel/flush', () => {
    vi.useFakeTimers();
    const spy = vi.fn();
    const debounced = debounce(spy, 350);

    debounced('p');
    debounced('pa');
    debounced('par');
    debounced('para');
    expect(spy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(349);
    expect(spy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('para');

    debounced('cancelled');
    debounced.cancel();
    vi.advanceTimersByTime(500);
    expect(spy).toHaveBeenCalledTimes(1);

    debounced('flushed');
    debounced.flush();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenLastCalledWith('flushed');
  });

  it('throttles high-frequency bursts with leading and trailing invocation', () => {
    vi.useFakeTimers();
    const spy = vi.fn();
    const throttled = throttle(spy, 150);

    throttled(1); // leading
    throttled(2);
    throttled(3); // trailing candidate
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenLastCalledWith(1);

    vi.advanceTimersByTime(150);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenLastCalledWith(3);

    throttled(4);
    throttled.cancel();
    vi.advanceTimersByTime(300);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('keeps controlled input synchronous in useDebouncedValue and clears empty string instantly', () => {
    vi.useFakeTimers();
    render(<DebouncedSearchHarness delayMs={300} />);

    const input = screen.getByLabelText('Search harness');
    fireEvent.change(input, { target: { value: 'Paracetamol' } });

    // Controlled input never loses keystrokes
    expect(screen.getByTestId('raw-val')).toHaveTextContent('Paracetamol');
    expect(screen.getByTestId('debounced-val')).toHaveTextContent('');

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(screen.getByTestId('debounced-val')).toHaveTextContent('Paracetamol');

    // Clearing search flushes immediately without waiting 300ms
    fireEvent.change(input, { target: { value: '' } });
    expect(screen.getByTestId('debounced-val')).toHaveTextContent('');
  });

  it('cleans up pending throttled callbacks cleanly on unmount', () => {
    vi.useFakeTimers();
    const spy = vi.fn();
    const { unmount } = render(<ThrottledScrollHarness onTick={spy} intervalMs={150} />);

    const btn = screen.getByRole('button', { name: 'Trigger' });
    fireEvent.click(btn); // leading
    fireEvent.click(btn); // queued trailing
    expect(spy).toHaveBeenCalledTimes(1);

    unmount();
    vi.advanceTimersByTime(300);
    // Trailing call must NOT fire after unmount
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('deduplicates concurrent requests, caches reads by TTL, invalidates on writes, and never caches failures', async () => {
    let calls = 0;
    const fetcher = vi.fn(async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return { count: calls };
    });

    // Two concurrent identical requests coalesce into ONE execution
    const [a, b] = await Promise.all([
      dedupeCachedRequest('medicines:patient:u1', fetcher, { ttlMs: 10000 }),
      dedupeCachedRequest('medicines:patient:u1', fetcher, { ttlMs: 10000 }),
    ]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(a).toEqual({ count: 1 });
    expect(b).toEqual({ count: 1 });

    // Subsequent call within TTL hits cache
    const c = await dedupeCachedRequest('medicines:patient:u1', fetcher, { ttlMs: 10000 });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(c).toEqual({ count: 1 });

    // Invalidation forces fresh Firestore read after write
    invalidateCachePrefix('medicines:patient:u1');
    const d = await dedupeCachedRequest('medicines:patient:u1', fetcher, { ttlMs: 10000 });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(d).toEqual({ count: 2 });

    // Failures are NEVER cached so retries always execute cleanly
    let attempt = 0;
    const flaky = vi.fn(async () => {
      attempt += 1;
      if (attempt === 1) throw new Error('Transient AI error');
      return { ok: true };
    });

    await expect(dedupeCachedRequest('ai-med:retry-test', flaky, { ttlMs: 60000 })).rejects.toThrow(
      'Transient AI error'
    );
    const recovered = await dedupeCachedRequest('ai-med:retry-test', flaky, { ttlMs: 60000 });
    expect(flaky).toHaveBeenCalledTimes(2);
    expect(recovered).toEqual({ ok: true });
  });
});
