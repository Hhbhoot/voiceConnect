// What our emails look like and say. Mail apps only understand simple HTML:
// tables, and styles on each element.
//
// These emails leave out the username: people choose it themselves and could
// use it to put their own text into our emails.

const FONT =
  "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

// Mail apps can only load the logo from the public website
const getWebsite = () => {
  const url = process.env.APP_URL?.replace(/\/+$/, "");
  return url?.startsWith("https://") ? url : null;
};

const paragraph = (text) =>
  `<p class="text" style="margin:0 0 16px;font-size:16px;line-height:24px;color:#151b28">${text}</p>`;

const codeBox = (code) => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px">
    <tr>
      <td class="box" align="center" style="padding:20px 8px;background:#f0effc;border-radius:8px">
        <span class="code" style="font-family:'SF Mono',Menlo,Consolas,monospace;font-size:34px;line-height:40px;font-weight:700;letter-spacing:8px;color:#4036cb">${code}</span>
      </td>
    </tr>
  </table>`;

const button = (label, link) => `
  <table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px">
    <tr>
      <td bgcolor="#4036cb" style="border-radius:8px">
        <a href="${link}" style="display:inline-block;padding:14px 24px;${FONT};font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none">${label}</a>
      </td>
    </tr>
  </table>
  <p class="muted" style="margin:0 0 4px;font-size:14px;line-height:20px;color:#5c6370">If the button does not work, copy this link into your browser:</p>
  <p style="margin:0 0 24px;font-size:14px;line-height:20px;word-break:break-all"><a class="link" href="${link}" style="color:#4036cb">${link}</a></p>`;

const notice = (text) => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px">
    <tr>
      <td class="line muted" style="padding-top:20px;border-top:1px solid #e0e3e8;font-size:14px;line-height:20px;color:#5c6370">${text}</td>
    </tr>
  </table>`;

// The preview is the line that mail apps show next to the subject
const layout = ({ title, preview, content, reason }) => {
  const website = getWebsite();
  const logo = website
    ? `<td style="padding-right:10px"><img src="${website}/app-icon-192.png" width="36" height="36" alt="" style="display:block;border:0;border-radius:8px"></td>`
    : "";
  const link = website
    ? `<br><a class="muted" href="${website}" style="color:#5c6370">${website.replace("https://", "")}</a>`
    : "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <meta name="supported-color-schemes" content="light dark">
    <title>${title}</title>
    <style>
      @media (max-width: 480px) {
        .card { padding: 24px 20px !important; }
      }
      @media (prefers-color-scheme: dark) {
        .page { background: #13151b !important; }
        .card { background: #191c24 !important; border-color: #2d313c !important; }
        .line { border-color: #2d313c !important; }
        .box { background: #262545 !important; }
        .text { color: #e8eaee !important; }
        .muted { color: #a0a6b1 !important; }
        .code, .link { color: #a9a4f5 !important; }
      }
    </style>
  </head>
  <body class="page" style="margin:0;padding:0;background:#f5f6f8;-webkit-text-size-adjust:100%">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0">${preview}${"&#847;&zwnj;&nbsp;".repeat(60)}</div>
    <table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f6f8;${FONT}">
      <tr>
        <td align="center" style="padding:32px 16px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
            <tr>
              <td style="padding:0 4px 20px">
                <table role="presentation" cellpadding="0" cellspacing="0">
                  <tr>
                    ${logo}
                    <td class="text" style="font-size:18px;line-height:24px;font-weight:600;color:#151b28">VoiceConnect</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td class="card" style="padding:32px;background:#ffffff;border:1px solid #e0e3e8;border-radius:12px;font-size:16px;line-height:24px">
                <h1 class="text" style="margin:0 0 16px;font-size:24px;line-height:32px;font-weight:700;color:#151b28">${title}</h1>
                ${content}
              </td>
            </tr>
            <tr>
              <td class="muted" align="center" style="padding:20px 16px 0;font-size:13px;line-height:20px;color:#5c6370">${reason}${link}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
};

const ABOUT_ACCOUNT =
  "You got this email because this address has a VoiceConnect account.";

export const confirmation = (code) => ({
  subject: `${code} is your VoiceConnect code`,
  text: `Enter this code in VoiceConnect to confirm your email address:

${code}

It works for 1 hour. Never give it to anyone else.

If you did not sign up for VoiceConnect, ignore this email.`,
  html: layout({
    title: "Confirm your email address",
    preview: "Enter this code to finish signing up. It works for 1 hour.",
    content:
      paragraph("Enter this code in VoiceConnect to finish signing up:") +
      codeBox(code) +
      paragraph("It works for 1 hour. Never give it to anyone else.") +
      notice("If you did not sign up for VoiceConnect, ignore this email."),
    reason:
      "You got this email because someone signed up for VoiceConnect with this address.",
  }),
});

export const passwordReset = (link) => ({
  subject: "Reset your VoiceConnect password",
  text: `Someone asked to reset the password of your VoiceConnect account.

Choose a new password here:
${link}

The link works once and expires in 1 hour.

If this wasn't you, ignore this email. Your password stays the same.`,
  html: layout({
    title: "Reset your password",
    preview: "Choose a new password. The link expires in 1 hour.",
    content:
      paragraph(
        "Someone asked to reset the password of your VoiceConnect account. The link works once and expires in 1 hour.",
      ) +
      button("Choose a new password", link) +
      notice(
        "If this wasn't you, ignore this email. Your password stays the same.",
      ),
    reason: ABOUT_ACCOUNT,
  }),
});

export const passwordChanged = () => ({
  subject: "Your VoiceConnect password was changed",
  text: `The password of your VoiceConnect account was just changed, and your other devices were signed out.

If this wasn't you, use "Forgot password?" on the sign in page right away, and change the password of your email account.`,
  html: layout({
    title: "Your password was changed",
    preview: "Your other devices were signed out.",
    content:
      paragraph(
        "The password of your VoiceConnect account was just changed, and your other devices were signed out.",
      ) +
      paragraph(
        '<strong>Wasn\'t you?</strong> Use "Forgot password?" on the sign in page right away, and change the password of your email account.',
      ),
    reason: ABOUT_ACCOUNT,
  }),
});

export const accountDeleted = () => ({
  subject: "Your VoiceConnect account was deleted",
  text: `Your VoiceConnect account was just deleted, together with your chats. This cannot be undone.

If this wasn't you, someone knows your password. Change it everywhere else you use it.`,
  html: layout({
    title: "Your account was deleted",
    preview: "Your account and your chats are gone.",
    content:
      paragraph(
        "Your VoiceConnect account was just deleted, together with your chats. This cannot be undone.",
      ) +
      paragraph(
        "<strong>Wasn't you?</strong> Someone knows your password. Change it everywhere else you use it.",
      ),
    reason:
      "You got this email because this address had a VoiceConnect account.",
  }),
});
