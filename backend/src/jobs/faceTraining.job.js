/** Trains the face profiles every night. Run by hand: npm run face:train */
const cron = require('node-cron');
const logger = require('../config/logger');
const { train } = require('../services/biometric/local/faceProfiles');

const run = (skipIfWithinHours) => train({ skipIfWithinHours })
  .catch((err) => logger.error(`[FACE TRAINING] Failed: ${err.message}`));

const initFaceTrainingJob = () => {
  // Every server fires at 2 AM; the first one trains and the others see its run
  cron.schedule('0 2 * * *', () => run(1), { timezone: 'Asia/Kolkata' });
  // First start after a deploy, or a night when the server was down
  setTimeout(() => run(26), 60 * 1000).unref();
  logger.info('Daily face training scheduled (2 AM IST).');
};

if (require.main === module) {
  require('dotenv').config();
  const { migrateFaceProfiles } = require('../database/migrations/migrate_face_profiles');
  migrateFaceProfiles()
    .then(() => train())
    .then((summary) => {
      console.log(summary || 'Not trained: another server is training now, or FACE_ENGINE=aws.');
      process.exit(0);
    })
    .catch((err) => { console.error('Face training failed:', err.message); process.exit(1); });
}

module.exports = { initFaceTrainingJob };
