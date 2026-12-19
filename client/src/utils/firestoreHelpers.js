export function withTimeout(
  promise,
  ms = 12000,
  message = 'Cloud Firestore took too long to respond. Please check your internet connection and confirm Cloud Firestore Database is created and rules are published in Firebase Console.'
) {
  let timerId;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      const err = new Error(message);
      err.code = 'firestore/timeout';
      reject(err);
    }, ms);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timerId);
  });
}
