const { query } = require('../../config/database');
const { getPaginationParams } = require('../../utils/helpers/helpers');
const { success, paginate, error, notFound } = require('../../utils/response/response');
const { registerClient, unregisterClient } = require('./service');
const announcements = require('./announcement.service');

// GET /notifications/stream (SSE Stream link)
const handleSSEStream = (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const userId = req.user.id;
  registerClient(userId, res);

  // Send initial ping to establish connection
  res.write(`data: ${JSON.stringify({ type: 'connected', message: 'SSE stream connected successfully.' })}\n\n`);

  // Periodic heartbeat comment to keep Nginx/proxy connections alive
  const heartbeat = setInterval(() => {
    res.write(':\n\n');
  }, 15000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unregisterClient(userId, res);
  });
};

// GET /notifications (filtered list)
const getNotifications = async (req, res, next) => {
  try {
    const { page, limit, offset } = getPaginationParams(req.query);
    const { unread_only, category, search } = req.query;

    let where = `WHERE user_id = $1 AND created_at >= NOW() - INTERVAL '48 hours' AND (is_read = false OR COALESCE(read_at, created_at) >= NOW() - INTERVAL '2 hours')`;
    const values = [req.user.id];
    let idx = 2;

    if (unread_only === 'true') {
      where += ` AND is_read = false`;
    }
    if (category) {
      where += ` AND category = $${idx++}`;
      values.push(category);
    }
    if (search) {
      where += ` AND (title ILIKE $${idx} OR message ILIKE $${idx})`;
      values.push(`%${search}%`);
      idx++;
    }

    const [count, data, unreadCount] = await Promise.all([
      query(`SELECT COUNT(*) FROM notifications ${where}`, values),
      query(`SELECT * FROM notifications ${where} ORDER BY created_at DESC LIMIT $${idx} OFFSET $${idx + 1}`, [...values, limit, offset]),
      query(`SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND is_read = false AND category != 'chat' AND created_at >= NOW() - INTERVAL '48 hours'`, [req.user.id]),
    ]);

    return success(res, {
      notifications: data.rows,
      unread_count: parseInt(unreadCount.rows[0].count),
      pagination: { 
        total: parseInt(count.rows[0].count), 
        page, 
        limit, 
        totalPages: Math.ceil(count.rows[0].count / limit) 
      }
    });
  } catch (err) {
    next(err);
  }
};

// GET /notifications/unread
const getUnreadNotifications = async (req, res, next) => {
  try {
    const { rows: unread } = await query(`
      SELECT * FROM notifications 
      WHERE user_id = $1 AND is_read = false AND category != 'chat' AND created_at >= NOW() - INTERVAL '48 hours'
      ORDER BY created_at DESC LIMIT 5
    `, [req.user.id]);
    
    const { rows: [count] } = await query(`
      SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND is_read = false AND category != 'chat' AND created_at >= NOW() - INTERVAL '48 hours'
    `, [req.user.id]);

    return success(res, {
      unread_count: parseInt(count.count),
      notifications: unread
    });
  } catch (err) {
    next(err);
  }
};

// PUT or POST /notifications/read (supports single ID or array of IDs under id, ids, or notification_ids)
const markRead = async (req, res, next) => {
  try {
    const { id, ids, notification_ids } = req.body || {};
    let targetIds = [];

    if (Array.isArray(ids)) {
      targetIds = [...ids];
    } else if (Array.isArray(notification_ids)) {
      targetIds = [...notification_ids];
    } else if (ids) {
      targetIds = [ids];
    } else if (notification_ids) {
      targetIds = [notification_ids];
    } else if (id) {
      targetIds = [id];
    }

    if (targetIds.length === 0 && req.params.id) {
      targetIds.push(req.params.id);
    }

    if (targetIds.length === 0) {
      return error(res, 'No notification IDs provided', 400);
    }

    const result = await query(`
      UPDATE notifications 
      SET is_read = true, read_at = NOW() 
      WHERE id = ANY($1::uuid[]) AND user_id = $2
    `, [targetIds, req.user.id]);

    if (result.rowCount === 0) {
      return notFound(res, 'No matching notifications found');
    }
    return success(res, {}, 'Marked as read');
  } catch (err) {
    next(err);
  }
};

// PUT /notifications/read-all
const markAllRead = async (req, res, next) => {
  try {
    await query(`
      UPDATE notifications 
      SET is_read = true, read_at = NOW() 
      WHERE user_id = $1
    `, [req.user.id]);
    return success(res, {}, 'All notifications marked as read');
  } catch (err) {
    next(err);
  }
};

// DELETE /notifications/:id (or /notifications/clear-all)
const deleteNotification = async (req, res, next) => {
  try {
    if (req.params.id === 'all' || req.params.id === 'clear-all') {
      await query(`
        DELETE FROM notifications 
        WHERE user_id = $1
      `, [req.user.id]);
      return success(res, {}, 'All notifications cleared successfully');
    }

    const result = await query(`
      DELETE FROM notifications 
      WHERE id = $1 AND user_id = $2
    `, [req.params.id, req.user.id]);
    if (result.rowCount === 0) {
      return notFound(res, 'Notification not found');
    }
    return success(res, {}, 'Notification deleted successfully');
  } catch (err) {
    next(err);
  }
};

// GET /notifications/settings
const getSettings = async (req, res, next) => {
  try {
    const { rows: [pref] } = await query(`
      SELECT * FROM notification_preferences WHERE user_id = $1
    `, [req.user.id]);

    if (pref) {
      return success(res, pref);
    }

    // Insert defaults if not present
    const { rows: [newPref] } = await query(`
      INSERT INTO notification_preferences (user_id) VALUES ($1) RETURNING *
    `, [req.user.id]);

    return success(res, newPref);
  } catch (err) {
    next(err);
  }
};

// PUT /notifications/settings
const saveSettings = async (req, res, next) => {
  try {
    const { 
      email_enabled, sms_enabled, app_enabled, marketing_enabled, 
      commission_enabled, kyc_enabled, application_enabled, language, frequency,
      messenger_enabled, sound_enabled
    } = req.body;

    const { rows: [updated] } = await query(`
      INSERT INTO notification_preferences (
        user_id, email_enabled, sms_enabled, app_enabled, marketing_enabled, 
        commission_enabled, kyc_enabled, application_enabled, language, frequency,
        messenger_enabled, sound_enabled
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      ON CONFLICT (user_id) DO UPDATE SET
        email_enabled = EXCLUDED.email_enabled,
        sms_enabled = EXCLUDED.sms_enabled,
        app_enabled = EXCLUDED.app_enabled,
        marketing_enabled = EXCLUDED.marketing_enabled,
        commission_enabled = EXCLUDED.commission_enabled,
        kyc_enabled = EXCLUDED.kyc_enabled,
        application_enabled = EXCLUDED.application_enabled,
        language = EXCLUDED.language,
        frequency = EXCLUDED.frequency,
        messenger_enabled = EXCLUDED.messenger_enabled,
        sound_enabled = EXCLUDED.sound_enabled
      RETURNING *
    `, [
      req.user.id, 
      email_enabled !== undefined ? email_enabled : true,
      sms_enabled !== undefined ? sms_enabled : true,
      app_enabled !== undefined ? app_enabled : true,
      marketing_enabled !== undefined ? marketing_enabled : true,
      commission_enabled !== undefined ? commission_enabled : true,
      kyc_enabled !== undefined ? kyc_enabled : true,
      application_enabled !== undefined ? application_enabled : true,
      language || 'en',
      frequency || 'instant',
      messenger_enabled !== undefined ? messenger_enabled : true,
      sound_enabled !== undefined ? sound_enabled : true
    ]);

    return success(res, updated, 'Preferences updated successfully');
  } catch (err) {
    next(err);
  }
};

// PUT /notifications/toggle-mute - Simple toggle for mute/unmute notifications and emails
const toggleMute = async (req, res, next) => {
  try {
    const { mute_notifications, mute_emails } = req.body;

    const { rows: [pref] } = await query(`
      SELECT * FROM notification_preferences WHERE user_id = $1
    `, [req.user.id]);

    if (!pref) {
      // Create new preference with mute settings
      const { rows: [newPref] } = await query(`
        INSERT INTO notification_preferences (user_id, app_enabled, email_enabled)
        VALUES ($1, $2, $3)
        RETURNING *
      `, [
        req.user.id,
        mute_notifications !== undefined ? !mute_notifications : true,
        mute_emails !== undefined ? !mute_emails : true
      ]);
      return success(res, newPref, 'Mute preferences saved');
    }

    // Update existing preference
    const { rows: [updated] } = await query(`
      UPDATE notification_preferences
      SET 
        app_enabled = COALESCE($2, app_enabled),
        email_enabled = COALESCE($3, email_enabled),
        updated_at = NOW()
      WHERE user_id = $1
      RETURNING *
    `, [
      req.user.id,
      mute_notifications !== undefined ? !mute_notifications : pref.app_enabled,
      mute_emails !== undefined ? !mute_emails : pref.email_enabled
    ]);

    return success(res, updated, 'Mute preferences updated');
  } catch (err) {
    next(err);
  }
};

// POST /notifications/device-token — Register or refresh a device push token
const registerDeviceToken = async (req, res, next) => {
  try {
    const token = String(req.body.token || req.body.device_token || '').trim();
    const deviceType = String(req.body.deviceType || req.body.device_type || 'mobile').trim();
    const platform = req.body.platform ? String(req.body.platform).trim() : null;

    if (!token) {
      return error(res, 'A device token is required', 400);
    }

    const { rows: [record] } = await query(`
      INSERT INTO device_tokens (user_id, token, device_type, platform, is_active, last_seen_at, updated_at)
      VALUES ($1, $2, $3, $4, TRUE, NOW(), NOW())
      ON CONFLICT (token)
      DO UPDATE SET
        user_id = EXCLUDED.user_id,
        device_type = EXCLUDED.device_type,
        platform = EXCLUDED.platform,
        is_active = TRUE,
        last_seen_at = NOW(),
        updated_at = NOW()
      RETURNING id, token, device_type, platform, is_active, last_seen_at
    `, [req.user.id, token, deviceType, platform]);

    return success(res, record, 'Device token registered successfully');
  } catch (err) {
    next(err);
  }
};

// DELETE /notifications/device-token — Unregister a device push token
const unregisterDeviceToken = async (req, res, next) => {
  try {
    const token = String(req.body.token || req.query.token || '').trim();

    if (!token) {
      return error(res, 'A device token is required', 400);
    }

    await query(`
      UPDATE device_tokens
      SET is_active = FALSE, updated_at = NOW()
      WHERE token = $1 AND user_id = $2
    `, [token, req.user.id]);

    return success(res, { token }, 'Device token unregistered');
  } catch (err) {
    next(err);
  }
};

// Reach and engagement per announcement. The counters on the row are the fallback for announcements
// whose recipient rows were removed by the old 48-hour clean-up.
const ENGAGEMENT_JOIN = `
  LEFT JOIN LATERAL (
    SELECT
      GREATEST(COUNT(*), COALESCE(a.reach_count, 0))::int AS reach,
      GREATEST(COUNT(ar.read_at), COALESCE(a.views_count, 0))::int AS views,
      GREATEST(COUNT(ar.acknowledged_at), COALESCE(a.acknowledgements_count, 0))::int AS acknowledgements
    FROM announcement_recipients ar WHERE ar.announcement_id = a.id
  ) e ON TRUE`;
const ENGAGEMENT_COLUMNS = `
  e.reach, e.views, e.acknowledgements,
  CASE WHEN e.reach > 0 THEN ROUND(LEAST(e.views::numeric / e.reach, 1) * 100, 1)::float ELSE 0 END AS engagement_rate`;
// A published announcement past its expiry is shown as expired
const CURRENT_STATUS = `(CASE
  WHEN UPPER(a.status) IN ('PUBLISHED', 'PUBLISH') AND a.expires_at <= NOW() THEN 'EXPIRED'
  WHEN UPPER(a.status) = 'PUBLISH' THEN 'PUBLISHED'
  ELSE UPPER(a.status)
END)`;

// GET /announcements (list active matching user role OR full Super Admin console)
const getAnnouncements = async (req, res, next) => {
  try {
    const currentRole = (req.user?.role || 'CUSTOMER').toLowerCase();

    // If superadmin requesting all announcements for management
    if (currentRole === 'super_admin' && (req.query.admin === 'true' || req.originalUrl?.includes('/superadmin'))) {
      const { search, status, audience, priority, date_from, date_to } = req.query;
      let where = `WHERE a.status <> 'DELETED'`;
      const values = [];
      let idx = 1;

      if (search) {
        where += ` AND (a.title ILIKE $${idx} OR a.announcement_id ILIKE $${idx} OR a.short_description ILIKE $${idx})`;
        values.push(`%${search}%`);
        idx++;
      }
      if (status && status !== 'all') {
        where += ` AND LOWER(${CURRENT_STATUS}) = LOWER($${idx})`;
        values.push(status);
        idx++;
      }
      if (audience && audience !== 'all') {
        where += ` AND (LOWER(a.audience_type) = LOWER($${idx}) OR LOWER(a.target_role) = LOWER($${idx}))`;
        values.push(audience);
        idx++;
      }
      if (priority && priority !== 'all') {
        where += ` AND LOWER(a.priority) = LOWER($${idx})`;
        values.push(priority);
        idx++;
      }
      if (date_from) {
        where += ` AND a.created_at >= $${idx}`;
        values.push(date_from);
        idx++;
      }
      if (date_to) {
        where += ` AND a.created_at <= $${idx}`;
        values.push(date_to);
        idx++;
      }

      const { rows } = await query(`
        SELECT 
          a.*,
          ${CURRENT_STATUS} AS status,
          COALESCE(u.full_name, 'Super Admin') as creator_name,
          ${ENGAGEMENT_COLUMNS}
        FROM announcements a
        LEFT JOIN users u ON u.id = a.created_by
        ${ENGAGEMENT_JOIN}
        ${where}
        ORDER BY a.created_at DESC
      `, values);

      return success(res, rows);
    }

    return success(res, await announcements.listForUser(req.user));
  } catch (err) {
    next(err);
  }
};

// GET /superadmin/announcements/stats
const getAnnouncementStats = async (req, res, next) => {
  try {
    const [counts, reach, audience, priority, top, trend] = await Promise.all([
      query(`
        SELECT 
          COUNT(*) as total,
          COUNT(*) FILTER (WHERE status = 'PUBLISHED') as published,
          COUNT(*) FILTER (WHERE status = 'SCHEDULED') as scheduled,
          COUNT(*) FILTER (WHERE status = 'DRAFT') as drafts,
          COUNT(*) FILTER (WHERE status = 'EXPIRED') as expired
        FROM (SELECT ${CURRENT_STATUS} AS status FROM announcements a WHERE a.status <> 'DELETED') current
      `),
      query(`
        SELECT COUNT(DISTINCT ar.user_id) as total_reach
        FROM announcement_recipients ar JOIN announcements a ON a.id = ar.announcement_id
        WHERE a.status <> 'DELETED'
      `),
      query(`
        SELECT 
          COALESCE(NULLIF(audience_type, ''), target_role, 'ALL_USERS') as audience,
          COUNT(*) as count
        FROM announcements
        WHERE status <> 'DELETED'
        GROUP BY 1
      `),
      query(`
        SELECT 
          UPPER(priority) as priority,
          COUNT(*) as count
        FROM announcements
        WHERE status <> 'DELETED'
        GROUP BY 1
      `),
      query(`
        SELECT 
          a.id, a.announcement_id, a.title, a.message, ${CURRENT_STATUS} AS status, a.priority, a.created_at,
          ${ENGAGEMENT_COLUMNS}
        FROM announcements a
        ${ENGAGEMENT_JOIN}
        WHERE a.status <> 'DELETED' AND e.views > 0
        ORDER BY engagement_rate DESC, reach DESC
        LIMIT 5
      `),
      query(`
        SELECT 
          TO_CHAR(created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') as date,
          COUNT(*) FILTER (WHERE LOWER(status) IN ('publish','published')) as published,
          COUNT(*) FILTER (WHERE LOWER(status) IN ('schedule','scheduled')) as scheduled,
          COUNT(*) FILTER (WHERE LOWER(status) IN ('draft')) as drafts
        FROM announcements
        WHERE created_at >= NOW() - INTERVAL '30 days' AND status <> 'DELETED'
        GROUP BY 1
        ORDER BY 1 ASC
      `)
    ]);

    return success(res, {
      kpis: {
        total: parseInt(counts.rows[0]?.total || 0),
        published: parseInt(counts.rows[0]?.published || 0),
        scheduled: parseInt(counts.rows[0]?.scheduled || 0),
        drafts: parseInt(counts.rows[0]?.drafts || 0),
        expired: parseInt(counts.rows[0]?.expired || 0),
        total_reach: parseInt(reach.rows[0]?.total_reach || 0),
      },
      audience_distribution: audience.rows,
      priority_distribution: priority.rows,
      top_performing: top.rows,
      trend_statistics: trend.rows
    });
  } catch (err) {
    next(err);
  }
};

// Helper to resolve announcement by UUID or Code safely without PostgreSQL type error
const getAnnouncementByIdOrCode = async (idOrCode) => {
  if (!idOrCode) return null;
  const { rows: [ann] } = await query(`
    SELECT a.*, u.full_name as creator_name, u.email as creator_email
    FROM announcements a
    LEFT JOIN users u ON u.id = a.created_by
    WHERE a.id::text = $1 OR a.announcement_id = $1
  `, [idOrCode]);
  return ann || null;
};

// GET /superadmin/announcement/:id/analytics
const getAnnouncementAnalytics = async (req, res, next) => {
  try {
    const { id } = req.params;
    const ann = await getAnnouncementByIdOrCode(id);

    if (!ann) return notFound(res, 'Announcement not found');

    const [totals, aggregates, recipients, auditLogs] = await Promise.all([
      query(`SELECT ${ENGAGEMENT_COLUMNS} FROM announcements a ${ENGAGEMENT_JOIN} WHERE a.id = $1`, [ann.id]),
      query(`
        SELECT 
          COUNT(*) as total_targeted,
          COUNT(*) FILTER (WHERE delivery_status = 'DELIVERED') as delivered,
          COUNT(*) FILTER (WHERE read_at IS NOT NULL) as viewed,
          COUNT(*) FILTER (WHERE clicked_at IS NOT NULL) as clicked,
          COUNT(*) FILTER (WHERE acknowledged_at IS NOT NULL) as acknowledged
        FROM announcement_recipients
        WHERE announcement_id = $1
      `, [ann.id]),
      query(`
        SELECT 
          ar.*, 
          u.full_name, u.email, u.role, u.designation,
          pp.partner_code
        FROM announcement_recipients ar
        JOIN users u ON u.id = ar.user_id
        LEFT JOIN partner_profiles pp ON pp.user_id = u.id
        WHERE ar.announcement_id = $1
        ORDER BY ar.created_at DESC
        LIMIT 200
      `, [ann.id]),
      query(`
        SELECT * FROM announcement_audit_logs
        WHERE announcement_id = $1
        ORDER BY created_at ASC
      `, [ann.id])
    ]);

    const agg = aggregates.rows[0] || {};
    const { reach: totalTargeted = 0, views: viewed = 0, acknowledgements: acknowledged = 0, engagement_rate = 0 } = totals.rows[0] || {};
    const delivered = parseInt(agg.delivered || 0);
    const clicked = parseInt(agg.clicked || 0);

    return success(res, {
      announcement: ann,
      performance: {
        total_targeted: totalTargeted,
        delivered,
        viewed,
        clicked,
        acknowledged,
        engagement_rate
      },
      recipients: recipients.rows,
      audit_timeline: auditLogs.rows
    });
  } catch (err) {
    next(err);
  }
};

// GET /superadmin/announcements/history (fetch full audit history of announcement operations)
const getAnnouncementHistoryController = async (req, res, next) => {
  try {
    const { rows } = await query(`
      SELECT 
        l.id,
        l.announcement_id,
        l.action,
        l.performed_by,
        COALESCE(l.performed_by_name, u.full_name, 'Super Admin') as performed_by_name,
        l.old_value,
        l.new_value,
        l.created_at,
        COALESCE(a.title, l.new_value->>'title', l.old_value->>'title', 'Announcement Event') as announcement_title,
        COALESCE(a.announcement_id, l.new_value->>'announcement_id', l.old_value->>'announcement_id') as announcement_code,
        COALESCE(a.status, l.new_value->>'status') as announcement_status
      FROM announcement_audit_logs l
      LEFT JOIN announcements a ON a.id = l.announcement_id
      LEFT JOIN users u ON u.id = l.performed_by
      ORDER BY l.created_at DESC
      LIMIT 300
    `);

    return success(res, rows, 'Announcement audit history loaded');
  } catch (err) {
    next(err);
  }
};

// SUPER ADMIN announcement methods
const handle = (work) => async (req, res, next) => {
  try {
    await work(req, res);
  } catch (err) {
    next(err);
  }
};

const createAnnouncement = handle(async (req, res) => {
  const { announcement, userIds } = await announcements.createAnnouncement(req.user, req.body || {});
  const done = { PUBLISHED: `Announcement sent to ${userIds.length} users`, SCHEDULED: 'Announcement scheduled', DRAFT: 'Draft saved' };
  return success(res, announcement, done[announcement.status]);
});
const updateWith = (toBody, message) => handle(async (req, res) =>
  success(res, await announcements.updateAnnouncement(req.user, req.params.id, toBody(req.body || {})), message));

const updateAnnouncement = updateWith(body => body, 'Announcement updated successfully');
const publishAnnouncement = updateWith(() => ({ status: 'PUBLISHED' }), 'Announcement published');
const scheduleAnnouncement = updateWith(body => ({ status: 'SCHEDULED', scheduled_at: body.scheduled_at }), 'Announcement scheduled');
const cancelAnnouncement = updateWith(() => ({ status: 'CANCELLED' }), 'Announcement withdrawn');

const deleteAnnouncement = handle(async (req, res) => {
  await announcements.deleteAnnouncement(req.user, req.params.id);
  return success(res, {}, 'Announcement deleted successfully');
});
const recordAnnouncementRead = handle(async (req, res) => {
  await announcements.recordEngagement(req.user, req.params.id);
  return success(res, {}, 'Announcement read recorded');
});
const recordAnnouncementAck = handle(async (req, res) => {
  await announcements.recordEngagement(req.user, req.params.id, { acknowledge: true });
  return success(res, {}, 'Announcement acknowledged successfully');
});

// A direct alert is an announcement that is published at once
const broadcastNotification = handle(async (req, res) => {
  const { target_role, partner_ids, title, message, priority } = req.body || {};
  const { announcement, userIds } = await announcements.createAnnouncement(req.user, {
    title, message, priority, audience_type: target_role, target_team_ids: partner_ids
  }, { codePrefix: 'ANN-BCAST-', action: 'Direct Broadcast Alert' });
  return success(res, announcement, `Alert sent to ${userIds.length} users.`);
});

const getNotificationReports = async (req, res, next) => {
  try {
    const { rows: summary } = await query(`
      SELECT 
        status, 
        COUNT(*) as total_count 
      FROM notifications 
      GROUP BY status
    `);

    const { rows: templates } = await query(`
      SELECT * FROM notification_templates
    `);

    return success(res, {
      summary,
      templates
    });
  } catch (err) {
    next(err);
  }
};

const getActivityLogsController = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id;
    if (!partnerId) return error(res, 'Partner profile required', 400);

    const { rows } = await query(`
      SELECT * FROM activity_logs
      WHERE partner_id = $1
      ORDER BY created_at DESC LIMIT 100
    `, [partnerId]);

    return success(res, rows, 'Activity timeline loaded');
  } catch (err) {
    next(err);
  }
};

const getAuditLogsController = async (req, res, next) => {
  try {
    const { rows } = await query(`
      SELECT a.*, u.email, u.role as user_role
      FROM audit_logs a
      LEFT JOIN users u ON u.id = a.user_id
      ORDER BY a.created_at DESC LIMIT 100
    `);

    return success(res, rows, 'Audit logs loaded');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  handleSSEStream,
  getNotifications,
  getUnreadNotifications,
  markRead,
  markAllRead,
  deleteNotification,
  getSettings,
  saveSettings,
  toggleMute,
  registerDeviceToken,
  unregisterDeviceToken,
  getAnnouncements,
  getAnnouncementStats,
  getAnnouncementAnalytics,
  createAnnouncement,
  updateAnnouncement,
  publishAnnouncement,
  scheduleAnnouncement,
  cancelAnnouncement,
  deleteAnnouncement,
  recordAnnouncementRead,
  recordAnnouncementAck,
  broadcastNotification,
  getNotificationReports,
  getActivityLogsController,
  getAuditLogsController,
  getAnnouncementHistoryController
};
