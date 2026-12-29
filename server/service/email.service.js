// Sends emails through Resend (https://resend.com)

const API_URL = "https://api.resend.com/emails";
const SEND_TIMEOUT = 10000;

const isDevelopment = () => process.env.NODE_ENV === "development";

// In development, emails are printed instead when Resend is not set up
export const isEmailAvailable = () =>
  Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM) ||
  isDevelopment();

const send = async ({ to, subject, text, html }) => {
  const { RESEND_API_KEY, EMAIL_FROM } = process.env;
  if (!RESEND_API_KEY || !EMAIL_FROM) {
    if (!isDevelopment()) throw new Error("Email is not set up");
    console.log(`📧 Email to ${to} (not sent)\n${subject}\n\n${text}`);
    return;
  }

  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: EMAIL_FROM, to: [to], subject, text, html }),
    signal: AbortSignal.timeout(SEND_TIMEOUT),
  });
  if (!response.ok) {
    const details = (await response.text()).slice(0, 300);
    throw new Error(`Resend answered ${response.status}: ${details}`);
  }
};

const layout = (content) => `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:32px 16px;background:#f5f6f8;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#151b28">
    <div style="max-width:480px;margin:0 auto;padding:32px;background:#ffffff;border:1px solid #e0e3e8;border-radius:8px;font-size:16px;line-height:1.5">
      <p style="margin:0 0 24px;font-weight:600">VoiceConnect</p>
      ${content}
    </div>
  </body>
</html>`;

const paragraph = (text) => `<p style="margin:0 0 16px">${text}</p>`;

// These emails leave out the username: people choose it themselves and could
// use it to put their own text into our emails.

export const sendConfirmationEmail = (to, code) =>
  send({
    to,
    subject: `${code} is your VoiceConnect code`,
    text: `Enter this code in VoiceConnect to confirm your email address:

${code}

It works for 1 hour. Never give it to anyone else.

If you did not sign up for VoiceConnect, ignore this email.`,
    html: layout(
      paragraph(
        "Enter this code in VoiceConnect to confirm your email address:",
      ) +
        `<p style="margin:24px 0;font-size:32px;font-weight:600;letter-spacing:4px">${code}</p>` +
        paragraph("It works for 1 hour. Never give it to anyone else.") +
        paragraph(
          "If you did not sign up for VoiceConnect, ignore this email.",
        ),
    ),
  });

export const sendPasswordResetEmail = (to, link) =>
  send({
    to,
    subject: "Reset your VoiceConnect password",
    text: `Someone asked to reset the password of your VoiceConnect account.

Choose a new password here:
${link}

The link works once and expires in 1 hour.

If this wasn't you, ignore this email. Your password stays the same.`,
    html: layout(
      paragraph(
        "Someone asked to reset the password of your VoiceConnect account.",
      ) +
        `<p style="margin:24px 0"><a href="${link}" style="display:inline-block;padding:12px 20px;background:#4036cb;color:#ffffff;border-radius:6px;font-weight:600;text-decoration:none">Choose a new password</a></p>` +
        paragraph("The link works once and expires in 1 hour.") +
        paragraph(
          "If this wasn't you, ignore this email. Your password stays the same.",
        ),
    ),
  });

export const sendPasswordChangedEmail = (to) =>
  send({
    to,
    subject: "Your VoiceConnect password was changed",
    text: `The password of your VoiceConnect account was just changed, and your other devices were signed out.

If this wasn't you, use "Forgot password?" on the sign in page right away, and change the password of your email account.`,
    html: layout(
      paragraph(
        "The password of your VoiceConnect account was just changed, and your other devices were signed out.",
      ) +
        paragraph(
          'If this wasn\'t you, use "Forgot password?" on the sign in page right away, and change the password of your email account.',
        ),
    ),
  });

export const sendAccountDeletedEmail = (to) =>
  send({
    to,
    subject: "Your VoiceConnect account was deleted",
    text: `Your VoiceConnect account was just deleted, together with your chats. This cannot be undone.

If this wasn't you, someone knows your password. Change it everywhere else you use it.`,
    html: layout(
      paragraph(
        "Your VoiceConnect account was just deleted, together with your chats. This cannot be undone.",
      ) +
        paragraph(
          "If this wasn't you, someone knows your password. Change it everywhere else you use it.",
        ),
    ),
  });

// Names could otherwise add lines that look like ours
const onOneLine = (text) => String(text).replace(/\s+/g, " ");

// To the people who run the app. Only text, as it contains what users wrote.
// Without REPORT_EMAIL, reports are only in the database.
export const sendReportEmail = async (report) => {
  const to = process.env.REPORT_EMAIL;
  if (!to || !isEmailAvailable()) return;
  await send({
    to,
    subject: `VoiceConnect report: ${report.reason}`,
    text: `Someone reported a person on VoiceConnect.

Reason: ${report.reason}
Reported person: ${onOneLine(report.reportedName)} (${report.reported})
Reported by: ${onOneLine(report.reporterName)} (${report.reporter})
Messages included: ${report.messages.length}

What they wrote:
${report.details || "Nothing"}

The full report is in the database, in the collection "reports": ${report.id}`,
  });
};
