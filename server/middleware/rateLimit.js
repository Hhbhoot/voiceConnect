import rateLimit, { ipKeyGenerator } from "express-rate-limit";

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
