const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const multer = require('multer');

const uploadDir = path.join(__dirname, '../../../public/uploads/contests');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const upload = multer({
  storage: multer.memoryStorage(),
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
router.post('/', jwtAuth, roleCheck('ADMIN', 'SUPER_ADMIN'), upload.single('banner'), createContest);
router.put('/:id', jwtAuth, roleCheck('ADMIN', 'SUPER_ADMIN'), upload.single('banner'), updateContest);
router.delete('/:id', jwtAuth, roleCheck('ADMIN', 'SUPER_ADMIN'), deleteContest);

module.exports = router;
