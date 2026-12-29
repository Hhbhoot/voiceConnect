import bcrypt from "bcryptjs";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { sendConfirmationEmail } from "../../service/email.service.js";
import Signup from "./signup.model.js";

const CODE_LIFETIME = 60 * 60 * 1000;
const SIGNUP_LIFETIME = 24 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 5;

// With the secret: all codes could be tried on a plain hash from a leaked
// database
const hash = (email, code) =>
  createHmac("sha256", process.env.JWT_SECRET)
    .update(`${email.toLowerCase()} ${code}`)
    .digest("hex");

const isSame = (a, b) => timingSafeEqual(Buffer.from(a), Buffer.from(b));

const newCode = (email) => {
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  return {
    code,
    fields: {
      codeHash: hash(email, code),
      codeExpiresAt: new Date(Date.now() + CODE_LIFETIME),
      attempts: 0,
    },
  };
};

// Saves the code once it was sent: if that fails, the one the person already has
// goes on working. Without an answer in time it may have been sent.
const sendAndSave = async (email, code, save) => {
  try {
    await sendConfirmationEmail(email, code);
  } catch (error) {
    if (error.name === "TimeoutError") await save();
    throw error;
  }
  await save();
};

// Remembers who signed up and emails them a code
export const startSignup = async ({
  email: writtenEmail,
  username,
  password,
  gender,
}) => {
  const email = writtenEmail.toLowerCase();
  const { code, fields } = newCode(email);
  const signup = {
    username,
    gender,
    password: await bcrypt.hash(password, 12),
    expiresAt: new Date(Date.now() + SIGNUP_LIFETIME),
    ...fields,
  };
  await sendAndSave(email, code, () =>
    Signup.findOneAndUpdate({ email }, signup, { upsert: true }),
  );
};

// The unconfirmed sign-up with this address and password, or null. The code
// alone is not enough: someone else may have signed up with this person's
// address, and must not get an account when this person enters the code.
export const findSignup = async (email, password) => {
  const signup = await Signup.findOne({
    email: email.toLowerCase(),
    expiresAt: { $gt: new Date() },
  });
  return signup && (await bcrypt.compare(password, signup.password))
    ? signup
    : null;
};

// Replaces the code. Does nothing if the person signed up again meanwhile.
export const sendNewCode = async (signup) => {
  const { code, fields } = newCode(signup.email);
  await sendAndSave(signup.email, code, () =>
    Signup.updateOne(
      { _id: signup._id, password: signup.password },
      // The sign-up lasts at least as long as the code
      { $set: fields, $max: { expiresAt: fields.codeExpiresAt } },
    ),
  );
};

// Whether this is the current code. Counts first, so that trying many at the
// same time does not help.
export const checkCode = async (signup, code) => {
  const current = await Signup.findOneAndUpdate(
    {
      _id: signup._id,
      password: signup.password,
      codeExpiresAt: { $gt: new Date() },
      attempts: { $lt: MAX_ATTEMPTS },
    },
    { $inc: { attempts: 1 } },
  );
  return Boolean(current && isSame(current.codeHash, hash(signup.email, code)));
};

export const forgetSignup = (email) =>
  Signup.deleteOne({ email: email.toLowerCase() });
