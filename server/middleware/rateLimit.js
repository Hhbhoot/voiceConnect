import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { isEmailAvailable } from "../service/email.service.js";

const MINUTE = 60 * 1000;

// Counts are kept in memory: they reset on restart and are per server process.
const createLimiter = (options) =>
  rateLimit({
    standardHeaders: "draft-7",
    legacyHeaders: false,
    ...options,
  });

const emailOf = (req) =>
  typeof req.body?.email === "string"
    ? req.body.email.slice(0, 254).toLowerCase()
    : "";

// Password guessing against one account. The key includes the IP so that an
// attacker cannot lock the real owner out from elsewhere.
export const loginAccountLimiter = createLimiter({
  windowMs: 15 * MINUTE,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${emailOf(req)}`,
  message: { error: "Too many login attempts. Please try again later." },
});

// One address trying many accounts
export const loginIpLimiter = createLimiter({
  windowMs: 15 * MINUTE,
  limit: 50,
  skipSuccessfulRequests: true,
  message: { error: "Too many login attempts. Please try again later." },
});

// Mass account creation
export const registerLimiter = createLimiter({
  windowMs: 60 * MINUTE,
  limit: 20,
  message: { error: "Too many signup attempts. Please try again later." },
});

// Emails with a code to one address, whoever asks for them. Also limits how many
// codes can be tried, as each allows a few attempts. Use after the checks of the
// request: whatever gets here counts, also if sending fails.
export const confirmationEmailLimiter = createLimiter({
  windowMs: 60 * MINUTE,
  limit: 10,
  skip: () => !isEmailAvailable(),
  keyGenerator: emailOf,
  message: { error: "Too many emails were sent. Please try again in an hour." },
});

// Guessing codes and passwords of sign-ups
export const confirmEmailLimiter = createLimiter({
  windowMs: 15 * MINUTE,
  limit: 30,
  message: { error: "Too many attempts. Please try again later." },
});

// Sending many emails, to one person or to many
export const forgotPasswordLimiter = createLimiter({
  windowMs: 60 * MINUTE,
  limit: 10,
  message: { error: "Too many requests. Please try again in an hour." },
});

export const resetPasswordLimiter = createLimiter({
  windowMs: 15 * MINUTE,
  limit: 20,
  message: { error: "Too many attempts. Please try again later." },
});

// Guessing the current password of a signed-in account
export const changePasswordLimiter = createLimiter({
  windowMs: 15 * MINUTE,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => req.user.id,
  message: { error: "Too many attempts. Please try again later." },
});

// Collecting the usernames of everyone
export const contactSearchLimiter = createLimiter({
  windowMs: MINUTE,
  limit: 60,
  keyGenerator: (req) => req.user.id,
  message: { error: "Too many searches. Please wait a minute." },
});

// Each one reads many messages
export const messageSearchLimiter = createLimiter({
  windowMs: MINUTE,
  limit: 60,
  keyGenerator: (req) => req.user.id,
  message: { error: "Too many searches. Please wait a minute." },
});

// Notifying many strangers
export const contactRequestLimiter = createLimiter({
  windowMs: 60 * MINUTE,
  limit: 50,
  keyGenerator: (req) => req.user.id,
  message: { error: "Too many requests. Please try again in an hour." },
});

// Adding many people to groups
export const createGroupLimiter = createLimiter({
  windowMs: 60 * MINUTE,
  limit: 20,
  skipFailedRequests: true,
  keyGenerator: (req) => req.user.id,
  message: { error: "Too many new groups. Please try again in an hour." },
});

// Notifying the same people again and again, by removing and adding them
export const addMembersLimiter = createLimiter({
  windowMs: 60 * MINUTE,
  limit: 60,
  skipFailedRequests: true,
  keyGenerator: (req) => req.user.id,
  message: { error: "Too many people added. Please try again in an hour." },
});

// Uploading many photos, and disturbing everyone in a group with changes
export const changeGroupLimiter = createLimiter({
  windowMs: 60 * MINUTE,
  limit: 60,
  skipFailedRequests: true,
  keyGenerator: (req) => req.user.id,
  message: { error: "Too many changes. Please try again in an hour." },
});

export const reportLimiter = createLimiter({
  windowMs: 60 * MINUTE,
  limit: 10,
  keyGenerator: (req) => req.user.id,
  message: { error: "Too many reports. Please try again in an hour." },
});
