const path = require('path');
const multer = require('multer');

const MAX_CSV_BYTES = 5 * 1024 * 1024;

// Phones and browsers label CSV files differently (Excel on Windows sends application/vnd.ms-excel),
// so the extension decides and the type only has to be a plausible one.
const CSV_TYPES = ['text/csv', 'text/plain', 'text/comma-separated-values', 'application/csv', 'application/vnd.ms-excel', 'application/octet-stream'];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_CSV_BYTES, files: 1 },
  fileFilter: (req, file, cb) => {
    const isCsv = path.extname(file.originalname || '').toLowerCase() === '.csv' && CSV_TYPES.includes(String(file.mimetype).toLowerCase());
    if (isCsv) return cb(null, true);
    const err = new Error('Only CSV files are allowed');
    err.statusCode = 400;
    return cb(err, false);
  }
});

/** Accepts one CSV file, kept in memory as req.file. */
const uploadCsv = (field) => upload.single(field);

module.exports = { uploadCsv };
