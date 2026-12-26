// Loaded into the server under test: requests to Cloudinary go to a local
// address instead, so tests can see what would be uploaded or deleted.
import http from "node:http";
import https from "node:https";

const target = new URL(process.env.FAKE_CLOUDINARY_URL);
const originalRequest = https.request;

https.request = (options, callback) =>
  options.hostname === "api.cloudinary.com"
    ? http.request(
        {
          ...options,
          protocol: "http:",
          agent: undefined,
          hostname: target.hostname,
          port: target.port,
        },
        callback,
      )
    : originalRequest(options, callback);
