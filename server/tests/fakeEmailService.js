// Loaded into the server under test: emails go to a local address instead of
// Brevo, so tests can read them. Written there in a simpler form.
const originalFetch = globalThis.fetch;

const simplify = (email) => ({
  from: `${email.sender.name} <${email.sender.email}>`,
  to: email.to.map((person) => person.email),
  subject: email.subject,
  text: email.textContent,
  html: email.htmlContent,
});

globalThis.fetch = (url, options) =>
  url === "https://api.brevo.com/v3/smtp/email"
    ? originalFetch(process.env.FAKE_EMAIL_URL, {
        ...options,
        body: JSON.stringify(simplify(JSON.parse(options.body))),
      })
    : originalFetch(url, options);
