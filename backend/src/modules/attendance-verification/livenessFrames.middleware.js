const multer = require('multer');
const { MAX_FRAMES } = require('../../services/biometric/local/localFace.provider');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: MAX_FRAMES, fileSize: 500 * 1024, fields: 20 },
  fileFilter: (req, file, cb) => cb(null, file.mimetype === 'image/jpeg'),
}).array('frames');

/** Reads camera frames from multipart requests. JSON requests, sent for the AWS engine, pass through untouched. */
module.exports = (req, res, next) => upload(req, res, (err) => {
  if (!err) return next();
  return res.status(400).json({ success: false, reason: 'INVALID_REQUEST', message: 'The face recording could not be read. Please retry.' });
});
