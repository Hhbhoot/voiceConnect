// Emails the people who run the app when something fails on the server: what,
// where and how often. Never the error's own message: it can contain addresses,
// what people wrote or our keys. That stays in the logs.
import mongoose from "mongoose";
import { isEmailAvailable, sendAlertEmail } from "./email.service.js";

// As it is written in stack traces
const SERVER_FOLDER = new URL("..", import.meta.url).href;
const MAX_KINDS = 20;
const CRASH_TIMEOUT = 5000;

// Errors often come together, so wait a moment before the first email
const delay = () => Number(process.env.ALERT_DELAY_MS) || 60 * 1000;
// The emails share their daily limit with those for users
const pause = () => Number(process.env.ALERT_PAUSE_MS) || 60 * 60 * 1000;

// In the database, so that a server that keeps restarting does not send more
const AlertTime = mongoose.model(
  "AlertTime",
  new mongoose.Schema({ _id: String, sentAt: Date }),
);

const logError = console.error.bind(console);
let waiting = new Map();
let timer;

const describe = (args) => {
  const error = args.find((arg) => arg instanceof Error);
  const title = typeof args[0] === "string" ? args[0] : "Unexpected error";
  const line = error?.stack
    ?.split("\n")
    .find(
      (line) =>
        /^\s+at /.test(line) &&
        line.includes(SERVER_FOLDER) &&
        !line.includes("node_modules"),
    );
  const [, place = ""] =
    line?.split(SERVER_FOLDER)[1].match(/^(.+:\d+):\d+/) ?? [];
  const code = String(error?.code ?? "");
  return {
    title: title
      .split("\n")[0]
      .replace(/\S+@\S+|[\w-]{24,}/g, "…")
      .replace(/:\s*$/, "")
      .slice(0, 100),
    type: [error?.name, /^\w{1,40}$/.test(code) && `code ${code}`]
      .filter(Boolean)
      .join(", "),
    place,
  };
};

const add = (failure) => {
  const key = [failure.title, failure.type, failure.place].join("|");
  const known = waiting.get(key);
  if (known) {
    known.count += failure.count;
    if (failure.first < known.first) known.first = failure.first;
    if (failure.last > known.last) known.last = failure.last;
  } else if (waiting.size < MAX_KINDS) {
    waiting.set(key, failure);
  }
};

const note = (args) => {
  const now = new Date();
  add({ ...describe(args), count: 1, first: now, last: now });
};

// Only one server, and only once per pause, gets a yes
const mayEmail = async (kind) => {
  try {
    await AlertTime.updateOne(
      { _id: kind, sentAt: { $lt: new Date(Date.now() - pause()) } },
      { sentAt: new Date() },
      { upsert: true },
    );
    return true;
  } catch (error) {
    if (error.code === 11000) return false;
    throw error;
  }
};

const toText = ({ title, type, place, count, first, last }) =>
  [
    title,
    count === 1
      ? `  Time: ${first.toISOString()}`
      : `  Times: ${count}, from ${first.toISOString()} to ${last.toISOString()}`,
    type && `  Type: ${type}`,
    place && `  Place: ${place}`,
  ]
    .filter(Boolean)
    .join("\n");

const emailWaiting = async (kind) => {
  if (!(await mayEmail(kind))) return false;
  const failures = [...waiting.values()];
  waiting = new Map();
  try {
    await sendAlertEmail({
      hasCrashed: kind === "crash",
      titles: failures.map(({ title }) => title),
      details: failures.map(toText).join("\n\n"),
    });
    return true;
  } catch (error) {
    failures.forEach(add);
    throw error;
  }
};

const schedule = () => {
  timer ??= setTimeout(async () => {
    try {
      await emailWaiting("errors");
    } catch (error) {
      logError("Alert email error:", error.message);
    }
    timer = undefined;
    if (waiting.size > 0) schedule();
  }, delay()).unref();
};

const crash = async (error) => {
  logError("❌ The server crashed:", error);
  note(["The server crashed", error]);
  const timeout = new Promise((resolve) => setTimeout(resolve, CRASH_TIMEOUT));
  await Promise.race([emailWaiting("crash"), timeout]).catch((emailError) =>
    logError("Alert email error:", emailError.message),
  );
  process.exit(1);
};

// Everything that fails is logged with console.error, so this sees it all
export const startAlerts = () => {
  if (!process.env.ALERT_EMAIL || !isEmailAvailable()) return false;
  console.error = (...args) => {
    logError(...args);
    // Node's own warnings, and files from users that Cloudinary could not read:
    // nothing is broken
    if (/^\(node:\d+\)/.test(args[0])) return;
    if (args.some((arg) => arg?.http_code === 400)) return;
    note(args);
    schedule();
  };
  process.once("uncaughtException", (error) => {
    process.on("uncaughtException", (next) => logError(next));
    crash(error);
  });
  return true;
};
