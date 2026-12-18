const express = require('express');
const router = express.Router();
const multer = require('multer');
const fs = require('fs');
const path = require('path');

const isProduction = process.env.NODE_ENV === 'production';
const uploadDir = path.join(__dirname, '../../../public/uploads/contests');
if (!isProduction && !fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = isProduction
  ? multer.memoryStorage()
  : multer.diskStorage({
      destination: (req, file, cb) => cb(null, uploadDir),
      filename: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
      }
    });

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

const jwtAuth = require('../../middleware/authentication/jwtAuth.middleware.js');
const roleCheck = require('../../middleware/authorization/role.middleware.js');
const { optionalAuth } = require('../../middleware/authentication/auth.middleware.js');
const {
  listContests,
  getContestById,
  listPendingContestAnnouncements,
  acknowledgeContest,
  createContest,
  updateContest,
  deleteContest
} = require('./controller.js');

// Employee contest announcement and acknowledgement
router.get(
  '/announcements/pending',
  jwtAuth,
  listPendingContestAnnouncements
);

router.post(
  '/:id/acknowledgement',
  jwtAuth,
  acknowledgeContest
);

// Public & Employee contest routes (optional token authentication)
router.get('/', optionalAuth, listContests);
router.get('/:id', optionalAuth, getContestById);

// Admin / Super Admin routes
router.post('/', jwtAuth, roleCheck('ADMIN', 'SUPER_ADMIN'), upload.fields([
  { name: 'banner', maxCount: 1 },
  { name: 'poster', maxCount: 1 }
]), createContest);
router.put('/:id', jwtAuth, roleCheck('ADMIN', 'SUPER_ADMIN'), upload.fields([
  { name: 'banner', maxCount: 1 },
  { name: 'poster', maxCount: 1 }
]), updateContest);
router.delete('/:id', jwtAuth, roleCheck('ADMIN', 'SUPER_ADMIN'), deleteContest);

module.exports = router;
