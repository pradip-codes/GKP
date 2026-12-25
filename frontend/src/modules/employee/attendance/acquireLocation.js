const MAX_ACCURACY_METERS = 50; // same limit as the server
const ACQUIRE_MS = 25000;
const PROMPT_MS = 90000; // while the browser is still asking the person for permission

const fail = (code) => Object.assign(new Error(code), { code });

/**
 * Watches the position until one reading is accurate enough.
 * Resolves { latitude, longitude, accuracy }; rejects with an error whose `code` is a key of attendanceMessages.
 * cancel() stops the watch; the promise then never settles.
 */
export default function acquireLocation() {
  let watchId = null;
  let timer = null;
  let done = false;

  const stop = () => {
    done = true;
    clearTimeout(timer);
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  };

  const promise = new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(fail('POSITION_UNAVAILABLE'));
      return;
    }

    let gotReading = false;
    let answered = false; // the permission question has been answered

    const finish = (settle, value) => {
      if (done) return;
      stop();
      settle(value);
    };
    const armTimer = (ms) => {
      clearTimeout(timer);
      if (!done) timer = setTimeout(() => finish(reject, fail(gotReading ? 'LOW_ACCURACY' : 'POSITION_UNAVAILABLE')), ms);
    };
    const onAnswered = () => {
      if (answered) return;
      answered = true;
      armTimer(ACQUIRE_MS);
    };

    const onPosition = ({ coords }) => {
      if (done) return;
      onAnswered();
      const { latitude, longitude, accuracy } = coords;
      if (![latitude, longitude, accuracy].every(Number.isFinite) || accuracy <= 0) return;
      gotReading = true;
      if (accuracy <= MAX_ACCURACY_METERS) finish(resolve, { latitude, longitude, accuracy });
    };
    const onError = (err) => {
      if (done) return;
      onAnswered();
      if (err.code === 1) finish(reject, fail('PERMISSION_DENIED'));
      else if (err.code === 2 && !gotReading) finish(reject, fail('POSITION_UNAVAILABLE'));
      // A timeout of one reading is not final; the watch goes on until the timer ends
    };

    armTimer(ACQUIRE_MS);
    navigator.permissions?.query({ name: 'geolocation' }).then((status) => {
      if (done || answered || status.state !== 'prompt') return;
      armTimer(PROMPT_MS);
      status.onchange = onAnswered;
    }).catch(() => {});

    watchId = navigator.geolocation.watchPosition(onPosition, onError, { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 });
  });

  return { promise, cancel: stop };
}
