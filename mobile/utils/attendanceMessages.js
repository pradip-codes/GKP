// Same texts as frontend/src/modules/employee/attendance/attendanceMessages.js
// Clear, employee-friendly messages explaining why attendance failed (and how to fix it).
const FACE_NOT_CLEAR = { title: 'Face Not Clear', message: 'Your face could not be captured clearly.', tip: 'Face the camera in bright light, remove sunglasses or mask, and hold still.' };
const PERMISSION_NEEDED = { title: 'Permission Needed', message: 'Camera or location permission is blocked.', tip: 'Allow Camera and Location for this app in your phone settings, then retry.' };
const NOT_CONFIRMED = { title: 'Location Not Confirmed', message: 'Your GPS signal was too weak to verify your location.', tip: 'Move near a window or open area, enable high-accuracy GPS, and retry.' };
const OUTSIDE = { title: 'Outside the Office Zone', message: 'Your current location is outside the allowed office boundary.', tip: 'Move inside the office building and try again.' };
const UNAVAILABLE = { title: 'Service Unavailable', message: 'The verification service is temporarily unavailable.', tip: 'Please try again in a few moments.' };
const EXPIRED = { title: 'Session Timed Out', message: 'Verification took too long and expired.', tip: 'Tap Try Again to start a fresh scan.' };
const PROFILE_INCOMPLETE = { title: 'Profile Not Complete', message: 'Your face reference or KYC is not completed yet.', tip: 'Complete your KYC/face enrollment first, then mark your attendance.' };
const GENERAL = { title: 'Attendance Not Marked', message: 'Verification could not be completed.', tip: 'Check your internet connection, camera, and location, then try again.' };
const ALREADY_MARKED = { title: 'Already Marked', message: 'Your attendance is already marked for today.', tip: 'No further check-in is needed today.' };
const CHECK_IN_REQUIRED = { title: 'Check-In Required', message: 'You have not checked in today yet.', tip: 'Please complete Check-In before trying to Check-Out.' };

const FAILURES = {
  OUTSIDE_BUILDING: OUTSIDE,
  LOCATION_MISMATCH: OUTSIDE,
  FACE_MISMATCH: { title: 'Face Not Matched', message: 'Your live photo did not match your registered face profile.', tip: 'Ensure good lighting, look straight at the camera, and remove glasses/mask if needed.' },
  NO_FACE_DETECTED: { title: 'No Face Detected', message: 'No face was visible in the camera frame.', tip: 'Center your face inside the circle and keep the camera steady.' },
  MULTIPLE_FACES: { title: 'Multiple Faces Detected', message: 'More than one face was seen in the camera.', tip: 'Make sure only your face is visible in the frame and try again.' },
  SPOOF_DETECTED: { title: 'Live Face Required', message: 'A photo or screen was detected instead of a live face.', tip: 'Look directly into the camera in person without using another phone or picture.' },
  BLURRY_IMAGE: FACE_NOT_CLEAR,
  LIVENESS_FAILED: FACE_NOT_CLEAR,
  CONFIDENCE_BELOW_THRESHOLD: FACE_NOT_CLEAR,
  AWS_EVALUATION_FAILED: FACE_NOT_CLEAR,
  PERMISSION_DENIED: PERMISSION_NEEDED,
  CAMERA_NOT_FOUND: { title: 'Camera Not Found', message: 'No camera could be accessed on this device.', tip: 'Close other apps using the camera or restart your phone.' },
  LOCATION_REQUIRED: PERMISSION_NEEDED,
  LOCATION_TIMEOUT: { title: 'Location Timed Out', message: 'Getting your GPS location took too long.', tip: 'Turn on Location/GPS, move near a window, and retry.' },
  LOW_ACCURACY: NOT_CONFIRMED,
  POSITION_UNAVAILABLE: NOT_CONFIRMED,
  INVALID_COORDINATES: NOT_CONFIRMED,
  MOCK_LOCATION_DETECTED: { title: 'Mock Location Detected', message: 'Attendance cannot be marked with a simulated/mock GPS app.', tip: 'Turn off mock location apps and contact HR if the issue persists.' },
  SESSION_EXPIRED: EXPIRED,
  LIVENESS_EXPIRED: EXPIRED,
  BIOMETRIC_REFERENCE_NOT_FOUND: PROFILE_INCOMPLETE,
  BIOMETRIC_ENROLLMENT_REQUIRED: PROFILE_INCOMPLETE,
  SCAN_TIMEOUT: { title: 'Scan Timed Out', message: 'Your face did not fill the oval in time.', tip: 'Hold the camera at eye level and move closer until your face fills the oval.' },
  FACE_TOO_CLOSE: { title: 'Too Close to the Camera', message: 'Your face was too close when the scan started.', tip: 'Start at arm\'s length, then move closer when asked.' },
  PHONE_SIDEWAYS: { title: 'Hold the Phone Upright', message: 'The scan does not work while the phone is sideways.', tip: 'Turn the phone upright and try again.' },
  SESSION_ALREADY_CONSUMED: EXPIRED,
  SESSION_NOT_FOUND: EXPIRED,
  VERIFICATION_SESSION_ALREADY_USED: EXPIRED,
  LIVENESS_PROCESSING: UNAVAILABLE,
  TOO_MANY_ATTEMPTS: { title: 'Too Many Attempts', message: 'Too many failed verification attempts in a short time.', tip: 'Please wait 15 minutes before trying again.' },
  LIVENESS_PROVIDER_NOT_CONFIGURED: UNAVAILABLE,
  LIVENESS_PROVIDER_ERROR: UNAVAILABLE,
  AWS_LIVENESS_ERROR: UNAVAILABLE,
  FACE_ENGINE_ERROR: UNAVAILABLE,
  NETWORK_ERROR: { title: 'Network Error', message: 'Could not reach the server to verify attendance.', tip: 'Check your mobile data or Wi-Fi connection and tap Try Again.' },
  ATTENDANCE_ALREADY_CHECKED_IN: ALREADY_MARKED,
  ALREADY_MARKED,
  ATTENDANCE_NOT_STARTED: CHECK_IN_REQUIRED,
  CHECK_IN_REQUIRED,
};

/** True when the employee must add a face photo before attendance can work. */
export const needsFacePhoto = (code) => FAILURES[code] === PROFILE_INCOMPLETE;

// Error states of the AWS face scan -> our codes
const SCAN_ERRORS = {
  TIMEOUT: 'SCAN_TIMEOUT',
  FACE_DISTANCE_ERROR: 'FACE_TOO_CLOSE',
  MULTIPLE_FACES_ERROR: 'MULTIPLE_FACES',
  MOBILE_LANDSCAPE_ERROR: 'PHONE_SIDEWAYS',
  CAMERA_ACCESS_ERROR: 'PERMISSION_DENIED',
  CAMERA_FRAMERATE_ERROR: 'CAMERA_NOT_FOUND',
  DEFAULT_CAMERA_NOT_FOUND_ERROR: 'CAMERA_NOT_FOUND',
  CONNECTION_TIMEOUT: 'NETWORK_ERROR',
  SERVER_ERROR: 'LIVENESS_PROVIDER_ERROR',
};

export const scanErrorCode = (state, message = '') => {
  if (SCAN_ERRORS[state]) return SCAN_ERRORS[state];
  if (/notfound|no camera|not available in this view/i.test(message)) return 'CAMERA_NOT_FOUND';
  if (/camera|permission|notallowed/i.test(message)) return 'PERMISSION_DENIED';
  if (/failed to load|failed to fetch|network|import/i.test(message)) return 'NETWORK_ERROR';
  return 'LIVENESS_FAILED';
};

const INTERNAL_ERROR_RE = /sql|postgres|syntax|stack|exception|econn|axios|undefined|null|internal server|token|secret|aws|arn:|status code/i;

export const sanitizeFailureReason = (raw) => {
  const txt = String(raw || '').trim();
  // Bare codes such as LOW_ACCURACY are for us, not for the employee
  if (!txt || txt.length > 160 || /^[A-Z_]+$/.test(txt) || INTERNAL_ERROR_RE.test(txt)) return '';
  return txt;
};

export const getAttendanceFailure = (code, detail = '') => {
  const base = FAILURES[code] || GENERAL;
  const safeDetail = sanitizeFailureReason(detail);
  if (!safeDetail || safeDetail.toLowerCase() === base.message.toLowerCase()) return base;
  return { ...base, detail: safeDetail };
};
