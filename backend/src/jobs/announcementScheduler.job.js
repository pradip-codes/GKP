const { query } = require('../config/database');
const logger = require('../config/logger');
const { publishScheduled } = require('../modules/notifications/announcement.service');

/** Publishes announcements whose time has come. One that fails stays scheduled and is retried on the next run. */
async function processScheduledAnnouncements() {
  let due;
  try {
    ({ rows: due } = await query(`
      SELECT id, announcement_id FROM announcements
      WHERE status = 'SCHEDULED' AND scheduled_at <= NOW()
      ORDER BY scheduled_at
    `));
  } catch (err) {
    logger.error('[Announcement Scheduler] Could not read the schedule:', err.message);
    return;
  }

  for (const ann of due) {
    try {
      const result = await publishScheduled(ann.id);
      if (result) logger.info(`[Announcement Scheduler] Published ${ann.announcement_id || ann.id} to ${result.userIds.length} user(s).`);
    } catch (err) {
      logger.error(`[Announcement Scheduler] Failed to publish ${ann.announcement_id || ann.id}:`, err.message);
    }
  }
}

module.exports = { processScheduledAnnouncements };
