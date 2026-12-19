/**
 * Lightweight, zero-dependency debounce and throttle utilities with explicit
 * cancel/flush controls so React components clean up timers reliably on unmount.
 */

export function debounce(fn, delayMs = 350) {
  let timerId = null;
  let lastArgs = null;
  let lastThis = null;

  function debounced(...args) {
    lastArgs = args;
    lastThis = this;
    if (timerId !== null) {
      clearTimeout(timerId);
    }
    timerId = setTimeout(() => {
      timerId = null;
      const argsToUse = lastArgs;
      const ctxToUse = lastThis;
      lastArgs = null;
      lastThis = null;
      fn.apply(ctxToUse, argsToUse);
    }, delayMs);
  }

  debounced.cancel = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    lastArgs = null;
    lastThis = null;
  };

  debounced.flush = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
      const argsToUse = lastArgs;
      const ctxToUse = lastThis;
      lastArgs = null;
      lastThis = null;
      return fn.apply(ctxToUse, argsToUse);
    }
    return undefined;
  };

  return debounced;
}

export function throttle(fn, intervalMs = 150, { leading = true, trailing = true } = {}) {
  let lastCallTime = 0;
  let timerId = null;
  let trailingArgs = null;
  let trailingThis = null;

  function invoke(now, ctx, args) {
    lastCallTime = now;
    return fn.apply(ctx, args);
  }

  function throttled(...args) {
    const now = Date.now();
    if (!lastCallTime && !leading) {
      lastCallTime = now;
    }

    const remaining = intervalMs - (now - lastCallTime);
    if (remaining <= 0 || remaining > intervalMs) {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      trailingArgs = null;
      trailingThis = null;
      return invoke(now, this, args);
    }

    if (trailing) {
      trailingArgs = args;
      trailingThis = this;
      if (timerId === null) {
        timerId = setTimeout(() => {
          timerId = null;
          const argsToUse = trailingArgs;
          const ctxToUse = trailingThis;
          trailingArgs = null;
          trailingThis = null;
          if (argsToUse) {
            invoke(leading ? Date.now() : 0, ctxToUse, argsToUse);
          }
        }, remaining);
      }
    }
    return undefined;
  }

  throttled.cancel = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    lastCallTime = 0;
    trailingArgs = null;
    trailingThis = null;
  };

  return throttled;
}
