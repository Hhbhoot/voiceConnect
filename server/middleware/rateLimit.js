import { ipKeyGenerator, rateLimit } from "express-rate-limit";

const MINUTE = 60 * 1000;

// Counts are kept in memory: they reset on restart and are per server process.
const createLimiter = (options) =>
  rateLimit({
    standardHeaders: "draft-7",
    legacyHeaders: false,
    ...options,
  });

// Password guessing against one account. The key includes the IP so that an
// attacker cannot lock the real owner out from elsewhere.
export const loginAccountLimiter = createLimiter({
  windowMs: 15 * MINUTE,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const email = String(req.body?.email ?? "")
      .slice(0, 254)
      .toLowerCase();
    return `${ipKeyGenerator(req.ip)}|${email}`;
  },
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

// Notifying many strangers
export const contactRequestLimiter = createLimiter({
  windowMs: 60 * MINUTE,
  limit: 50,
  keyGenerator: (req) => req.user.id,
  message: { error: "Too many requests. Please try again in an hour." },
});

export const reportLimiter = createLimiter({
  windowMs: 60 * MINUTE,
  limit: 10,
  keyGenerator: (req) => req.user.id,
  message: { error: "Too many reports. Please try again in an hour." },
});
