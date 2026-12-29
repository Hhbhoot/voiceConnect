// Sends emails through Brevo (https://developers.brevo.com). Not over SMTP:
// Render blocks that on its free plan.
import * as templates from "./email.templates.js";

const API_URL = "https://api.brevo.com/v3/smtp/email";
const SEND_TIMEOUT = 10000;

const isDevelopment = () => process.env.NODE_ENV === "development";

// In development, emails are printed instead when Brevo is not set up
export const isEmailAvailable = () =>
  Boolean(process.env.BREVO_API_KEY && process.env.EMAIL_FROM) ||
  isDevelopment();

// "VoiceConnect <no-reply@example.com>", or only the address
const parseSender = (sender) => {
  const [, name, email] = sender.match(/^(.*)<(.+)>\s*$/) ?? [];
  return email
    ? { name: name.trim() || "VoiceConnect", email: email.trim() }
    : { name: "VoiceConnect", email: sender.trim() };
};

const send = async ({ to, subject, text, html }) => {
  const { BREVO_API_KEY, EMAIL_FROM } = process.env;
  if (!BREVO_API_KEY || !EMAIL_FROM) {
    if (!isDevelopment()) throw new Error("Email is not set up");
    console.log(`📧 Email to ${to} (not sent)\n${subject}\n\n${text}`);
    return;
  }

  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      "api-key": BREVO_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      sender: parseSender(EMAIL_FROM),
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html,
    }),
    signal: AbortSignal.timeout(SEND_TIMEOUT),
  });
  if (!response.ok) {
    const answer = await response.text();
    throw new Error(
      `Brevo answered ${response.status}: ${answer.slice(0, 300)}`,
    );
  }
};

export const sendConfirmationEmail = (to, code) =>
  send({ to, ...templates.confirmation(code) });

export const sendPasswordResetEmail = (to, link) =>
  send({ to, ...templates.passwordReset(link) });

export const sendPasswordChangedEmail = (to) =>
  send({ to, ...templates.passwordChanged() });

export const sendAccountDeletedEmail = (to) =>
  send({ to, ...templates.accountDeleted() });

// To the people who run the app, see alerts.service.js
export const sendAlertEmail = ({ hasCrashed, titles, details }) =>
  send({
    to: process.env.ALERT_EMAIL,
    subject: hasCrashed
      ? "VoiceConnect crashed"
      : `VoiceConnect problem: ${titles[0]}${titles.length > 1 ? ` and ${titles.length - 1} more` : ""}`,
    text: `${hasCrashed ? "The VoiceConnect server crashed. Your hosting service should start it again." : "Something failed on the VoiceConnect server."}

${details}

The logs of the server say more: look for these times (UTC).
If more fails, the next email comes in about an hour.`,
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
