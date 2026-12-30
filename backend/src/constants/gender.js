const GENDERS = ['Male', 'Female', 'Other'];

/** 'female ' -> 'Female'; null when empty or not one of GENDERS. */
const normalizeGender = (value) => GENDERS.find((g) => g.toLowerCase() === String(value ?? '').trim().toLowerCase()) || null;

module.exports = { GENDERS, normalizeGender };
