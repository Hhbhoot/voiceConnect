// Loaded into the server under test: requests to Google's push service go to a
// local address instead, so tests can see exactly what would be sent.
import http from "node:http";
import https from "node:https";

const target = new URL(process.env.FAKE_PUSH_URL);
const originalRequest = https.request;

https.request = (options, callback) =>
  options.hostname === "fcm.googleapis.com"
    ? http.request(
        { ...options, hostname: target.hostname, port: target.port },
        callback,
      )
    : originalRequest(options, callback);
