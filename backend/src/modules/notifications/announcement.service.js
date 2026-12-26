const { query, getClient } = require('../../config/database');
const logger = require('../../config/logger');
const { bulkNotify, sendLiveUpdate } = require('./service');

/**
 * Announcement rules in one place: who an announcement is for, what may be saved, and publishing.
 * The create, edit, broadcast and scheduler paths and the users' own feed all use these.
 */

function httpError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

const asList = (value) => {
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
};

// ── Audience ───────────────────────────────────────────────────────────────

const AUDIENCES = ['ALL_USERS', 'ADMINS', 'ADMIN_DESIGNATION', 'EMPLOYEES', 'EMPLOYEE_DESIGNATION', 'MANAGERS', 'TEAM_LEADERS', 'TELECALLERS', 'PARTNERS'];
const AUDIENCE_ALIASES = {
  ALL: 'ALL_USERS', ADMIN: 'ADMINS', EMPLOYEE: 'EMPLOYEES', PARTNER: 'PARTNERS',
  MANAGER: 'MANAGERS', TEAM_LEADER: 'TEAM_LEADERS', TL: 'TEAM_LEADERS', TELECALLER: 'TELECALLERS', TC: 'TELECALLERS'
};
const canonicalAudience = (value) => {
  const type = String(value || 'ALL_USERS').trim().toUpperCase();
  return AUDIENCE_ALIASES[type] || type;
};

// The same job is stored as "TC", "TELECALLER" or "Telecaller" depending on the form that saved it
const DESIGNATION_ALIASES = {
  TC: 'TELECALLER', TL: 'TEAM LEADER', 'BACKEND OPERATOR': 'BACKEND', 'BACKEND OPERATION': 'BACKEND',
  'FINAL STATUS': 'FINAL STATUS OPERATOR', 'CARD ACTIVATION': 'CARD ACTIVATION OPERATOR',
  'OPERATIONS HEAD': 'OPERATIONAL HEAD', 'OPERATION HEAD': 'OPERATIONAL HEAD'
};
const canonicalDesignation = (value) => {
  const text = String(value || '').toUpperCase().replace(/[\s_-]+/g, ' ').trim();
  return DESIGNATION_ALIASES[text] || text;
};

/** user: { role, designations: [] } */
function matchesAudience(user, announcement) {
  const type = canonicalAudience(announcement.audience_type || announcement.target_role);
  const role = String(user.role || '').toUpperCase();
  const held = user.designations.map(canonicalDesignation).filter(Boolean);
  const wanted = asList(announcement.target_designations).map(canonicalDesignation);
  const holdsWord = (pattern) => held.some(d => pattern.test(d));

  switch (type) {
    case 'ALL_USERS': return true;
    case 'PARTNERS': return role === 'PARTNER';
    case 'EMPLOYEES': return role === 'EMPLOYEE';
    case 'ADMINS': return ['ADMIN', 'SUPER_ADMIN', 'SUB_ADMIN'].includes(role);
    case 'ADMIN_DESIGNATION': return wanted.some(d => held.includes(d) || (d === 'SUPER ADMIN' && role === 'SUPER_ADMIN'));
    case 'EMPLOYEE_DESIGNATION': return role === 'EMPLOYEE' && wanted.some(d => held.includes(d));
    case 'MANAGERS': return holdsWord(/\bMANAGERS?\b/);
    case 'TEAM_LEADERS': return holdsWord(/\b(TL|LEADER)\b/);
    case 'TELECALLERS': return holdsWord(/\b(TC|TELECALLER)\b/);
    default: return held.includes(canonicalDesignation(type)); // older rows used a designation as the audience
  }
}

const hasNamedTargets = (ann) => asList(ann.target_user_ids).length > 0 || asList(ann.target_team_ids).length > 0;

/** IDs of the active users an announcement goes to. Errors are thrown: "nobody" must never hide a failure. */
async function resolveTargetUsers(announcement, run = query) {
  if (hasNamedTargets(announcement)) {
    const { rows } = await run(`
      SELECT DISTINCT u.id
      FROM users u
      LEFT JOIN partner_profiles pp ON pp.user_id = u.id
      WHERE u.is_active = true
        AND (u.id::text = ANY($1::text[]) OR u.id::text = ANY($2::text[]) OR pp.id::text = ANY($2::text[]) OR to_jsonb(u)->>'team_id' = ANY($2::text[]))
    `, [asList(announcement.target_user_ids).map(String), asList(announcement.target_team_ids).map(String)]);
    return rows.map(r => r.id);
  }
  const { rows } = await run(`
    SELECT u.id, u.role::text AS role, u.designation, by_user.designation AS designation_2, by_code.designation AS designation_3
    FROM users u
    LEFT JOIN employees by_user ON by_user.user_id = u.id
    LEFT JOIN employees by_code ON by_code.employee_id = u.employee_id
    WHERE u.is_active = true
  `);
  const ids = rows
    .filter(u => matchesAudience({ role: u.role, designations: [u.designation, u.designation_2, u.designation_3] }, announcement))
    .map(u => u.id);
  return [...new Set(ids)];
}

// ── Users' own feed ────────────────────────────────────────────────────────

/** Live announcements this user should see: those delivered to them, and those for their group sent before they joined it. */
async function listForUser(user) {
  const { rows } = await query(`
    SELECT a.*, ar.id IS NOT NULL AS is_recipient, ar.read_at IS NOT NULL AS is_read, ar.acknowledged_at IS NOT NULL AS is_acknowledged
    FROM announcements a
    LEFT JOIN announcement_recipients ar ON ar.announcement_id = a.id AND ar.user_id = $1
    WHERE UPPER(a.status) IN ('PUBLISHED', 'PUBLISH')
      AND (a.expires_at IS NULL OR a.expires_at > NOW())
      AND (a.delivery_channels IS NULL OR a.delivery_channels @> '["in-app"]'::jsonb)
    ORDER BY COALESCE(a.published_at, a.created_at) DESC
  `, [user.id]);
  const profile = { role: user.actual_role || user.role, designations: [user.designation] };
  return rows
    .filter(a => a.is_recipient || (!hasNamedTargets(a) && matchesAudience(profile, a)))
    .map(({ is_recipient, target_user_ids, target_team_ids, ...a }) => a);
}

/** Records that a user has seen (and, with acknowledge, dismissed) an announcement. Counted once per user. */
async function recordEngagement(user, idOrCode, { acknowledge = false } = {}) {
  const ann = (await listForUser(user)).find(a => a.id === idOrCode || a.announcement_id === idOrCode);
  if (!ann) throw httpError('Announcement not found', 404);
  await query(`
    INSERT INTO announcement_recipients (announcement_id, user_id) VALUES ($1, $2)
    ON CONFLICT (announcement_id, user_id) DO NOTHING
  `, [ann.id, user.id]);
  const mark = async (column, counter) => {
    const { rows } = await query(`
      UPDATE announcement_recipients SET ${column} = NOW()
      WHERE announcement_id = $1 AND user_id = $2 AND ${column} IS NULL RETURNING id
    `, [ann.id, user.id]);
    if (rows.length) await query(`UPDATE announcements SET ${counter} = COALESCE(${counter}, 0) + 1 WHERE id = $1`, [ann.id]);
  };
  await mark('read_at', 'views_count');
  if (acknowledge) await mark('acknowledged_at', 'acknowledgements_count');
}

// ── Validation ─────────────────────────────────────────────────────────────

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const CHANNELS = ['in-app', 'email'];

function parseDate(value, label) {
  if (!value) return null;
  // A time without a zone comes from a date picker: it is Indian time
  const text = value instanceof Date ? value.toISOString() : String(value);
  const date = new Date(/T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(text) ? `${text}+05:30` : text);
  if (Number.isNaN(date.getTime())) throw httpError(`${label} is not a valid date and time.`);
  return date;
}

/** Checks and normalises the editable fields; `existing` supplies whatever the request leaves out. */
function readFields(body, existing = {}) {
  const pick = (key) => (body[key] !== undefined ? body[key] : existing[key]);
  const title = String(pick('title') || '').trim();
  const message = String(body.message || body.description || existing.message || existing.description || '').trim();
  if (!title || !message) throw httpError('Title and message are required');
  if (title.length > 255) throw httpError('The title can have at most 255 characters');

  const audience_type = canonicalAudience(body.audience_type || body.target_role || existing.audience_type || existing.target_role);
  if (!AUDIENCES.includes(audience_type) && audience_type !== canonicalAudience(existing.audience_type)) throw httpError('Unknown target audience');
  const byDesignation = audience_type.endsWith('_DESIGNATION');
  const target_designations = byDesignation ? asList(pick('target_designations')).map(String) : [];
  if (byDesignation && target_designations.length === 0) throw httpError('Select at least one target designation');

  const priority = String(pick('priority') || 'MEDIUM').toUpperCase();
  if (!PRIORITIES.includes(priority)) throw httpError('Unknown priority');

  let delivery_channels = asList(body.delivery_channels !== undefined ? body.delivery_channels : (existing.delivery_channels || ['in-app']));
  if (body.delivery_channels === undefined) delivery_channels = delivery_channels.filter(c => CHANNELS.includes(c));
  if (delivery_channels.includes('sms')) throw httpError('Announcements cannot be sent by SMS. Choose in-app or email.');
  if (delivery_channels.length === 0 || delivery_channels.some(c => !CHANNELS.includes(c))) throw httpError('Choose in-app, email or both');

  const redirect_url = String(pick('redirect_url') || '').trim() || null;
  if (redirect_url && !/^(https?:\/\/\S+|\/(?!\/)\S*)$/i.test(redirect_url)) throw httpError('The link must start with https:// or be a page of this site, such as /partner/products');

  const short = String(pick('short_description') || '').trim();
  return {
    title, message, audience_type, target_designations, priority, delivery_channels, redirect_url,
    short_description: short || message.slice(0, 150),
    banner_image: pick('banner_image') || null,
    target_user_ids: asList(pick('target_user_ids')),
    target_team_ids: asList(pick('target_team_ids')),
    scheduled_at: parseDate(pick('scheduled_at'), 'The publish time'),
    expires_at: parseDate(pick('expires_at'), 'The expiry')
  };
}

function readStatus(value, fallback) {
  const status = String(value || fallback).toUpperCase().replace(/^PUBLISH$/, 'PUBLISHED').replace(/^SCHEDULE$/, 'SCHEDULED');
  if (!['DRAFT', 'SCHEDULED', 'PUBLISHED', 'CANCELLED'].includes(status)) throw httpError('Unknown announcement status');
  return status;
}

function checkTimes(status, { scheduled_at, expires_at }) {
  if (status === 'SCHEDULED') {
    if (!scheduled_at) throw httpError('Choose the date and time to publish');
    if (scheduled_at.getTime() <= Date.now()) throw httpError('The publish time has already passed. Choose a later time.');
  }
  if (expires_at && ['SCHEDULED', 'PUBLISHED'].includes(status)) {
    const from = status === 'SCHEDULED' ? scheduled_at.getTime() : Date.now();
    if (expires_at.getTime() <= from) throw httpError(status === 'SCHEDULED' ? 'The expiry must be after the publish time' : 'The expiry must be in the future');
  }
}

// ── Saving and publishing ──────────────────────────────────────────────────

const JSON_FIELDS = ['target_designations', 'delivery_channels', 'target_user_ids', 'target_team_ids'];
const toColumns = (fields) => {
  const columns = { ...fields, description: fields.message, target_role: fields.audience_type.toLowerCase() };
  for (const key of JSON_FIELDS) columns[key] = JSON.stringify(columns[key]);
  return columns;
};

const logAudit = (run, id, action, user, oldValue, newValue) => run(`
  INSERT INTO announcement_audit_logs (announcement_id, action, performed_by, performed_by_name, old_value, new_value)
  VALUES ($1, $2, $3, $4, $5, $6)
`, [id, action, user?.id || null, user?.full_name || 'Super Admin', JSON.stringify(oldValue), JSON.stringify(newValue)]);

async function inTransaction(work) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const result = await work(client.query.bind(client));
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Marks a row published and stores who it went to. Runs inside the caller's transaction. */
async function publishRow(run, announcement) {
  const userIds = await resolveTargetUsers(announcement, run);
  // Publishing again after a withdrawal is a new send: it starts with its own audience and no views
  await run(`DELETE FROM announcement_recipients WHERE announcement_id = $1`, [announcement.id]);
  await run(`
    INSERT INTO announcement_recipients (announcement_id, user_id, delivery_status, delivered_at)
    SELECT $1, target::uuid, 'DELIVERED', NOW() FROM UNNEST($2::text[]) AS target
    ON CONFLICT (announcement_id, user_id) DO NOTHING
  `, [announcement.id, userIds]);
  const { rows: [published] } = await run(`
    UPDATE announcements SET status = 'PUBLISHED', published_at = NOW(), reach_count = $2,
      views_count = 0, acknowledgements_count = 0, updated_at = NOW()
    WHERE id = $1 RETURNING *
  `, [announcement.id, userIds.length]);
  return { announcement: published, userIds };
}

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

async function emailAnnouncement(ann, userIds) {
  const { sendEmail, getFrontendBaseUrl } = require('../../services/email/email.service');
  const { rows } = await query(`
    SELECT u.email FROM users u
    LEFT JOIN notification_preferences p ON p.user_id = u.id
    WHERE u.id::text = ANY($1::text[]) AND u.email IS NOT NULL AND COALESCE(p.email_enabled, TRUE)
  `, [userIds]);
  const link = ann.redirect_url?.startsWith('/') ? `${getFrontendBaseUrl().replace(/\/$/, '')}${ann.redirect_url}` : ann.redirect_url;
  const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto"><h2>${escapeHtml(ann.title)}</h2>`
    + `<p style="white-space:pre-line;line-height:1.5">${escapeHtml(ann.message)}</p>`
    + `${link ? `<p><a href="${escapeHtml(link)}">Open link</a></p>` : ''}<p style="color:#64748b">GharKaPaisa</p></div>`;
  const text = `${ann.title}\n\n${ann.message}${link ? `\n\n${link}` : ''}\n\nGharKaPaisa`;
  for (let i = 0; i < rows.length; i += 5) { // a few at a time, to stay within the mail provider's rate
    await Promise.allSettled(rows.slice(i, i + 5).map(r => sendEmail({ to: r.email, subject: ann.title, html, text })));
  }
}

/** Sends the notifications of a published announcement. Call after the transaction is committed. */
async function deliver(ann, userIds) {
  const channels = asList(ann.delivery_channels || ['in-app']);
  const jobs = [];
  if (channels.includes('in-app')) {
    const live = { type: 'announcement', data: { id: ann.id, title: ann.title } };
    userIds.forEach(id => sendLiveUpdate(id, live));
    jobs.push(bulkNotify(userIds, ann.title, ann.short_description || ann.message, 'info', {
      category: 'announcement', priority: ann.priority || 'MEDIUM', redirect_url: ann.redirect_url || null, announcement_id: ann.id
    }));
  }
  if (channels.includes('email')) jobs.push(emailAnnouncement(ann, userIds));
  for (const result of await Promise.allSettled(jobs)) {
    if (result.status === 'rejected') logger.error('[Announcements] Delivery failed:', result.reason?.message);
  }
}

const requireAudience = (userIds) => {
  if (userIds.length === 0) throw httpError('No active users match this audience, so nothing was published.');
};

async function createAnnouncement(user, body, { codePrefix = 'ANN-', action = 'Published Announcement' } = {}) {
  const status = readStatus(body.status, 'PUBLISHED');
  if (status === 'CANCELLED') throw httpError('A new announcement cannot be cancelled');
  const fields = readFields(body);
  if (status === 'PUBLISHED') fields.scheduled_at = null;
  checkTimes(status, fields);

  const result = await inTransaction(async (run) => {
    const { rows: [{ seq }] } = await run(`SELECT nextval('announcement_seq') as seq`);
    const columns = { announcement_id: `${codePrefix}${seq}`, ...toColumns(fields), status: status === 'PUBLISHED' ? 'DRAFT' : status, published_at: null, created_by: user.id };
    const names = Object.keys(columns);
    const { rows: [created] } = await run(
      `INSERT INTO announcements (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
      Object.values(columns)
    );
    await logAudit(run, created.id, 'Created Announcement', user, {}, { ...created, status });
    if (status !== 'PUBLISHED') return { announcement: created, userIds: [] };
    const published = await publishRow(run, created);
    requireAudience(published.userIds);
    await logAudit(run, created.id, action, user, {}, { status, reach: published.userIds.length });
    return published;
  });
  if (result.userIds.length) deliver(result.announcement, result.userIds);
  return result;
}

const audienceKey = (a) => JSON.stringify([
  canonicalAudience(a.audience_type || a.target_role), asList(a.target_designations).map(canonicalDesignation).sort(),
  asList(a.target_user_ids).map(String).sort(), asList(a.target_team_ids).map(String).sort()
]);

async function updateAnnouncement(user, idOrCode, body) {
  const result = await inTransaction(async (run) => {
    // Locked, so two clicks or the scheduler cannot publish the same announcement twice
    const { rows: [existing] } = await run(`
      SELECT * FROM announcements WHERE (id::text = $1 OR announcement_id = $1) AND status <> 'DELETED' FOR UPDATE
    `, [idOrCode]);
    if (!existing) throw httpError('Announcement not found', 404);

    const wasPublished = readStatus(existing.status, 'DRAFT') === 'PUBLISHED';
    const status = readStatus(body.status, existing.status);
    if (status === 'CANCELLED') {
      const { rows: [cancelled] } = await run(`UPDATE announcements SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1 RETURNING *`, [existing.id]);
      await logAudit(run, existing.id, wasPublished ? 'Withdrawn Announcement' : 'Cancelled Announcement', user, existing, cancelled);
      return { announcement: cancelled, userIds: [] };
    }

    const fields = readFields(body, existing);
    if (wasPublished) {
      if (status !== 'PUBLISHED') throw httpError('This announcement has already been sent. Withdraw it instead.', 409);
      if (audienceKey(fields) !== audienceKey(existing)) throw httpError('The audience cannot change after sending. Create a new announcement for the other users.', 409);
      fields.scheduled_at = existing.scheduled_at;
      const unchangedExpiry = String(fields.expires_at) === String(existing.expires_at && new Date(existing.expires_at));
      if (!unchangedExpiry) checkTimes(status, fields);
    } else {
      if (status === 'PUBLISHED') fields.scheduled_at = null;
      checkTimes(status, fields);
    }

    const columns = { ...toColumns(fields), ...(status === 'PUBLISHED' ? {} : { status }) };
    const names = Object.keys(columns);
    const { rows: [updated] } = await run(
      `UPDATE announcements SET ${names.map((n, i) => `${n} = $${i + 2}`).join(', ')}, updated_at = NOW() WHERE id = $1 RETURNING *`,
      [existing.id, ...Object.values(columns)]
    );
    await logAudit(run, existing.id, 'Updated Announcement', user, existing, updated);
    if (wasPublished || status !== 'PUBLISHED') return { announcement: updated, userIds: [] };
    const published = await publishRow(run, updated);
    requireAudience(published.userIds);
    await logAudit(run, existing.id, 'Published Announcement', user, { status: existing.status }, { status, reach: published.userIds.length });
    return published;
  });
  if (result.userIds.length) deliver(result.announcement, result.userIds);
  return result.announcement;
}

/** Hidden rather than erased, so the audit history still shows who deleted what. */
async function deleteAnnouncement(user, idOrCode) {
  await inTransaction(async (run) => {
    const { rows: [existing] } = await run(`
      SELECT * FROM announcements WHERE (id::text = $1 OR announcement_id = $1) AND status <> 'DELETED' FOR UPDATE
    `, [idOrCode]);
    if (!existing) throw httpError('Announcement not found', 404);
    await run(`UPDATE announcements SET status = 'DELETED', updated_at = NOW() WHERE id = $1`, [existing.id]);
    await logAudit(run, existing.id, 'Deleted Announcement', user, existing, { status: 'DELETED' });
  });
}

/** Publishes one due announcement. Returns null if it was already taken, cancelled or moved. */
async function publishScheduled(id) {
  const result = await inTransaction(async (run) => {
    const { rows: [due] } = await run(`
      SELECT * FROM announcements WHERE id = $1 AND status = 'SCHEDULED' AND scheduled_at <= NOW() FOR UPDATE SKIP LOCKED
    `, [id]);
    if (!due) return null;
    const published = await publishRow(run, due);
    await logAudit(run, id, 'Published Scheduled Announcement', { id: due.created_by, full_name: 'System Scheduler' }, { status: 'SCHEDULED' }, { status: 'PUBLISHED', reach: published.userIds.length });
    return published;
  });
  if (result?.userIds.length) deliver(result.announcement, result.userIds);
  return result;
}

module.exports = {
  canonicalAudience, matchesAudience, resolveTargetUsers, listForUser, recordEngagement,
  createAnnouncement, updateAnnouncement, deleteAnnouncement, publishScheduled
};
