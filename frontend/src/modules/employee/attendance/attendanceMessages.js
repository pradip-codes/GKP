// The only texts an employee sees when attendance fails. Server messages carry internal detail, so they are never shown.
const FACE_NOT_CLEAR = { title: 'Face Not Clear', message: 'Please look at the camera in good light and try again.' };
const PERMISSION_NEEDED = { title: 'Permission Needed', message: 'Please allow the permissions for this site in your browser settings and try again.' };
const NOT_CONFIRMED = { title: 'Attendance Not Marked', message: 'Please move near a window or an open area and try again.' };
const OUTSIDE = { title: 'Outside the Building', message: 'You are outside the building. Please come inside and try again.' };
const UNAVAILABLE = { title: 'Not Available Right Now', message: 'Please try again after some time.' };
const EXPIRED = { title: 'Time Out', message: 'It took too long. Please try again.' };
const PROFILE_INCOMPLETE = { title: 'Profile Not Complete', message: 'Please complete your KYC first, then mark your attendance.' };
const GENERAL = { title: 'Attendance Not Marked', message: 'Something went wrong. Please try again.' };

const FAILURES = {
  OUTSIDE_BUILDING: OUTSIDE,
  LOCATION_MISMATCH: OUTSIDE,
  FACE_MISMATCH: { title: 'Face Not Matched', message: 'Your face did not match. Please try again.' },
  LIVENESS_FAILED: FACE_NOT_CLEAR,
  CONFIDENCE_BELOW_THRESHOLD: FACE_NOT_CLEAR,
  AWS_EVALUATION_FAILED: FACE_NOT_CLEAR,
  PERMISSION_DENIED: PERMISSION_NEEDED,
  LOCATION_REQUIRED: PERMISSION_NEEDED,
  LOW_ACCURACY: NOT_CONFIRMED,
  POSITION_UNAVAILABLE: NOT_CONFIRMED,
  INVALID_COORDINATES: NOT_CONFIRMED,
  MOCK_LOCATION_DETECTED: { title: 'Attendance Not Marked', message: 'Attendance cannot be marked from this device. Please contact HR.' },
  SESSION_EXPIRED: EXPIRED,
  LIVENESS_EXPIRED: EXPIRED,
  BIOMETRIC_REFERENCE_NOT_FOUND: PROFILE_INCOMPLETE,
  BIOMETRIC_ENROLLMENT_REQUIRED: PROFILE_INCOMPLETE,
  TOO_MANY_ATTEMPTS: { title: 'Too Many Attempts', message: 'Please wait 15 minutes and try again.' },
  LIVENESS_PROVIDER_NOT_CONFIGURED: UNAVAILABLE,
  LIVENESS_PROVIDER_ERROR: UNAVAILABLE,
  AWS_LIVENESS_ERROR: UNAVAILABLE,
  FACE_ENGINE_ERROR: UNAVAILABLE,
  ALREADY_MARKED: { title: 'Already Marked', message: 'Your attendance is already marked for today.' },
};

export const getAttendanceFailure = (code) => FAILURES[code] || GENERAL;
