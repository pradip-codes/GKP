const cron = require('node-cron');
const { query } = require('../config/database');
const logger = require('../config/logger');
const { sendEmail } = require('../services/email/email.service');
const { getBirthdayEmailRecipients } = require('../modules/employee-management/birthday.service');

// sendEmail does not throw when SES and SMTP both fail: it returns this id instead
const NOT_DELIVERED_ID = 'email-processed';

const escapeHtml = (value) =>
  String(value || '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);

const birthdayEmail = (name) => ({
  subject: `Happy Birthday, ${name}! 🎉`,
  text: `Dear ${name},

Wishing you a very Happy Birthday!

May your special day bring you happiness, success and wonderful memories. We wish you a fantastic year ahead filled with growth and achievements.

With warm wishes,
Yohesa Marketing & Consultation Pvt. Ltd.`,
  html: `
    <!DOCTYPE html>
    <html>
    <body style="margin:0;padding:30px 15px;background:#f4f8f6;font-family:Arial,sans-serif;color:#26332f;">
      <div style="max-width:560px;margin:auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #dceee6;">
        <div style="background:#0F766E;background:linear-gradient(135deg,#087F5B,#0F766E);padding:30px 20px;text-align:center;color:#ffffff;">
          <h1 style="margin:0;font-size:27px;">Happy Birthday!</h1>
          <p style="margin:10px 0 0;font-size:15px;">Celebrating you today 🎉</p>
        </div>
        <div style="padding:32px 28px;text-align:center;">
          <h2 style="color:#087F5B;font-size:23px;margin:0 0 20px;">Dear ${escapeHtml(name)},</h2>
          <p style="font-size:15px;line-height:1.8;color:#475569;">Wishing you a very Happy Birthday!</p>
          <p style="font-size:15px;line-height:1.8;color:#475569;">
            May your special day bring you happiness, success and wonderful memories.
            We wish you a fantastic year ahead filled with growth and achievements.
          </p>
          <p style="margin-top:30px;color:#334155;font-size:14px;line-height:1.7;">
            With warm wishes,<br/>
            <strong>Yohesa Marketing &amp; Consultation Pvt. Ltd.</strong>
          </p>
        </div>
      </div>
    </body>
    </html>
  `
});

/** Sends one email. Returns false when this year's email was already sent or another server is sending it. */
const sendBirthdayEmail = async (employee) => {
  const { rows: [claim] } = await query(
    `INSERT INTO employee_birthday_email_notifications (employee_id, birthday_year)
     VALUES ($1, $2)
     ON CONFLICT (employee_id, birthday_year) DO NOTHING
     RETURNING id`,
    [employee.id, employee.birthday_year]
  );
  if (!claim) return false;

  try {
    const result = await sendEmail({ to: employee.email, ...birthdayEmail(employee.name || 'Employee') });
    if (!result || result.messageId === NOT_DELIVERED_ID) throw new Error('no email service delivered it');
    return true;
  } catch (err) {
    // Remove the record so that the next hourly run tries again
    await query(`DELETE FROM employee_birthday_email_notifications WHERE id = $1`, [claim.id]);
    throw err;
  }
};

const processBirthdayEmails = async () => {
  try {
    const employees = await getBirthdayEmailRecipients();
    let sent = 0;
    for (const employee of employees) {
      try {
        if (await sendBirthdayEmail(employee)) {
          sent += 1;
          logger.info(`[BIRTHDAY-EMAIL] Sent to ${employee.employee_code}`);
        }
      } catch (err) {
        // The error text of a mail service can hold the address
        const reason = String(err.message).split(employee.email).join('[email]');
        logger.error(`[BIRTHDAY-EMAIL] Failed for ${employee.employee_code}: ${reason}`);
      }
    }
    if (employees.length) logger.info(`[BIRTHDAY-EMAIL] ${employees.length} birthday(s) today, ${sent} email(s) sent in this run.`);
  } catch (err) {
    logger.error(`[BIRTHDAY-EMAIL] Job failed: ${err.message}`);
  }
};

// Every hour from 9 AM to 6 PM: the later runs catch up after a failed email or a server that was down
const initBirthdayEmailJob = () => {
  cron.schedule('0 9-18 * * *', processBirthdayEmails, { timezone: 'Asia/Kolkata', noOverlap: true });
  logger.info('[BIRTHDAY-EMAIL] Scheduled hourly, 9 AM to 6 PM IST.');
};

module.exports = { initBirthdayEmailJob, processBirthdayEmails };
