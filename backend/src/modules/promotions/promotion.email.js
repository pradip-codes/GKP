const logger = require('../../config/logger');
const { sendEmail } = require('../../services/email/email.service');

const COMPANY = 'Yohesa Marketing & Consultation Pvt. Ltd.';
// sendEmail does not throw when SES and SMTP both fail: it returns this id instead
const NOT_DELIVERED_ID = 'email-processed';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const rupees = (value) => `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const longDate = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** p: { full_name, code, old_designation, new_designation, old_salary, new_salary, hike_amount, hike_percentage, effective_date 'YYYY-MM-DD' } */
const buildPromotionEmail = (p) => {
  const promoted = String(p.old_designation || '').trim().toLowerCase() !== p.new_designation.toLowerCase();
  const hiked = Number(p.hike_amount) > 0;
  const occasion = [promoted && 'Promotion', hiked && 'Salary Hike'].filter(Boolean).join(' & ');
  const hike = hiked ? `+${rupees(p.hike_amount)}${p.hike_percentage === null ? '' : ` / +${Number(p.hike_percentage).toFixed(1)}%`}` : '';
  const rows = [
    ['Employee', `${p.full_name} (${p.code})`],
    ...(promoted ? [['Previous Designation', p.old_designation || 'Not set'], ['New Designation', p.new_designation, true]] : [['Designation', p.new_designation]]),
    ...(hiked
      ? [['Previous Salary', Number(p.old_salary) > 0 ? `${rupees(p.old_salary)} per month` : 'Not set'], ['New Salary', `${rupees(p.new_salary)} per month`, true], ['Salary Hike', hike, true]]
      : Number(p.new_salary) > 0 ? [['Salary', `${rupees(p.new_salary)} per month (no change)`]] : []),
    ['Effective Date', longDate(p.effective_date)]
  ];
  const thanks = 'This is in recognition of your performance, dedication and consistent contribution. We are confident that you will continue to grow and inspire your team.';
  return {
    subject: `Congratulations on your ${occasion}, ${p.full_name}!`,
    text: `Dear ${p.full_name},

Congratulations! We are pleased to confirm your ${occasion}.

${rows.map(([label, value]) => `${label}: ${value}`).join('\n')}

${thanks}

With best wishes,
${COMPANY}`,
    html: `<!DOCTYPE html>
<html>
<body style="margin:0;padding:30px 15px;background:#f4f8f6;font-family:Arial,sans-serif;color:#26332f;">
  <div style="max-width:600px;margin:auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #dceee6;">
    <div style="background:#0F766E;padding:30px 24px;text-align:center;color:#ffffff;">
      <h1 style="margin:0;font-size:25px;">Congratulations!</h1>
      <p style="margin:10px 0 0;font-size:15px;">${escapeHtml(occasion)}</p>
    </div>
    <div style="padding:30px 26px;font-size:15px;line-height:1.7;color:#475569;">
      <p style="margin:0 0 14px;">Dear <strong>${escapeHtml(p.full_name)}</strong>,</p>
      <p style="margin:0 0 20px;">We are pleased to confirm your ${escapeHtml(occasion)}. The details are below.</p>
      <table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px;">
        ${rows.map(([label, value, strong]) => `<tr>
          <td style="padding:11px 12px;border:1px solid #e2e8f0;color:#64748b;width:42%;">${escapeHtml(label)}</td>
          <td style="padding:11px 12px;border:1px solid #e2e8f0;color:${strong ? '#0F766E' : '#1e293b'};font-weight:${strong ? 700 : 500};">${escapeHtml(value)}</td>
        </tr>`).join('')}
      </table>
      <p style="margin:22px 0 0;">${thanks}</p>
      <p style="margin:26px 0 0;color:#334155;">With best wishes,<br/><strong>${escapeHtml(COMPANY)}</strong></p>
    </div>
  </div>
</body>
</html>`
  };
};

/** Returns true when it was delivered. Never throws: the promotion is already saved. */
const sendPromotionEmail = async (email, promotion) => {
  try {
    if (!email) throw new Error('no email address is saved');
    const result = await sendEmail({ to: email, ...buildPromotionEmail(promotion) });
    if (!result || result.messageId === NOT_DELIVERED_ID) throw new Error('no email service delivered it');
    return true;
  } catch (err) {
    // The error text of a mail service can hold the address
    logger.error(`[PROMOTION-EMAIL] Failed for ${promotion.code}: ${String(err.message).split(email || '\n').join('[email]')}`);
    return false;
  }
};

module.exports = { buildPromotionEmail, sendPromotionEmail };
