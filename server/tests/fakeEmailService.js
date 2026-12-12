// Loaded into the server under test: emails go to a local address instead of
// Resend, so tests can read them.
const originalFetch = globalThis.fetch;

globalThis.fetch = (url, options) =>
  originalFetch(
    url === "https://api.resend.com/emails" ? process.env.FAKE_EMAIL_URL : url,
    options,
  );
