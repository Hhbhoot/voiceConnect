import { ZodError } from "zod";
import User from "../user/user.model.js";
import { isEmailAvailable } from "../../service/email.service.js";
import { confirmEmailSchema, loginSchema } from "./auth.schema.js";
import {
  checkCode,
  findSignup,
  forgetSignup,
  sendNewCode,
} from "./signup.service.js";
import { createToken } from "./token.js";

const handle = (action, message) => async (req, res, next) => {
  try {
    await action(req, res, next);
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({ error: error.issues[0].message });
    }
    if (error.code === 11000) {
      // Confirmed twice at the same time, or someone else took the username
      const isOwn = await User.findByEmail(req.body.email).catch(() => null);
      return res.status(409).json({
        error: isOwn
          ? "This email address already has an account. Sign in instead."
          : "This username was taken in the meantime. Sign up again with another one.",
      });
    }
    console.error(`${message}:`, error.message);
    res.status(500).json({ error: message });
  }
};

const NOT_FOUND =
  "This sign-up has expired or was already confirmed. Sign in, or sign up again.";

// Creates the account
export const confirmEmail = handle(async (req, res) => {
  const { email, password, code } = confirmEmailSchema.parse(req.body);
  const signup = await findSignup(email, password);
  if (!signup) return res.status(404).json({ error: NOT_FOUND });
  if (!(await checkCode(signup, code))) {
    return res.status(400).json({
      error: "This code is wrong or has expired. Check it or get a new one.",
    });
  }

  const { username, gender } = signup;
  const user = await User.create({ username, email, password, gender });
  await forgetSignup(email);
  console.log(`✅ New user registered: ${user._id}`);
  res.status(201).json({ user: user.toPublicJSON(), token: createToken(user) });
}, "The email address could not be confirmed");

export const checkResend = handle(async (req, res, next) => {
  const { email, password } = loginSchema.parse(req.body);
  if (!isEmailAvailable()) {
    return res.status(503).json({
      error: "Emails cannot be sent right now. Please sign up again.",
    });
  }
  const signup = await findSignup(email, password);
  if (!signup) return res.status(404).json({ error: NOT_FOUND });
  req.signup = signup;
  next();
}, "The email could not be sent");

export const resendCode = handle(async (req, res) => {
  await sendNewCode(req.signup);
  res.json({ message: "Sent" });
}, "The email could not be sent");
