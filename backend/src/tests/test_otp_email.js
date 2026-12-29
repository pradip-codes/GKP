// Run: node src/tests/test_otp_email.js   (AWS SES is mocked: nothing is sent)
const assert = require('assert');
const { SESClient } = require('@aws-sdk/client-ses');
let mail;
SESClient.prototype.send = async (command) => { mail = command.input.Message; return { MessageId: 'test' }; };
const { sendOtpEmail } = require('../services/email/email.service.js');

(async () => {
  await sendOtpEmail('user@example.com', '482913');
  assert(!mail.Subject.Data.includes('482913'), 'the subject is shown in notifications');
  const html = mail.Body.Html.Data;
  const visible = (text) => text.replace(/<!--[\s\S]*?-->|<head>[\s\S]*?<\/head>|<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  assert.equal(html.split('482913').length, 2, 'the code appears once');
  assert.match(visible(html), /^Open this email to see your verification code\./);
  assert(visible(html).indexOf('482913') > 1000, 'the code is far beyond the notification preview');
  assert(visible(html).endsWith('482913'), 'the code is the last thing in the email');
  assert(mail.Body.Text.Data.endsWith('482913'));
  if (process.argv[2]) require('fs').writeFileSync(process.argv[2], html);
  console.log('ok  the code is not in the subject or preview, and comes last');
})().catch((e) => { console.error(e); process.exit(1); });
