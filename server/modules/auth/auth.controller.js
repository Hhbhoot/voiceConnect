import { ZodError } from "zod";
import User from "../user/user.model.js";
import { loginSchema, registerSchema } from "./auth.schema.js";
import { isEmailAvailable } from "../../service/email.service.js";
import { findSignup, forgetSignup, startSignup } from "./signup.service.js";
import { createToken } from "./token.js";

export const login = async (req, res) => {
  try {
    const safeUser = loginSchema.parse(req.body);
    const { email, password } = safeUser;

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    // Find user by username
    const user = await User.findByEmail(email);
    if (!user && (await findSignup(email, password))) {
      return res.status(403).json({
        error: "Confirm your email address first",
        code: "EMAIL_NOT_CONFIRMED",
      });
    }
    if (!user) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    // Check password
    const isPasswordValid = await user.comparePassword(password);
    if (!isPasswordValid) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    console.log(`✅ User logged in: ${user._id}`);

    res.json({
      user: user.toPublicJSON(),
      token: createToken(user),
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({ error: error.issues[0].message });
    }
    console.error("Login error:", error);
    res.status(500).json({ error: "Login failed" });
  }
};

const refuseRegistration = (res, error) => {
  if (error instanceof ZodError) {
    return res.status(400).json({ error: error.issues[0].message });
  }
  if (error.code === 11000) {
    return res.status(400).json({
      error: error.keyPattern?.username
        ? "This username is already taken"
        : "Email already exists",
    });
  }
  console.error("Registration error:", error);
  res.status(500).json({ error: "Registration failed" });
};

// Before register, so that a request that is refused does not count as an email
export const checkRegistration = async (req, res, next) => {
  try {
    const safeUser = registerSchema.parse(req.body);

    const { username, password, gender, email } = safeUser;

    if (!username || !password || !gender || !email) {
      return res
        .status(400)
        .json({ error: "Username, password, gender, and email are required" });
    }

    if (username.length < 3) {
      return res
        .status(400)
        .json({ error: "Username must be at least 3 characters long" });
    }

    if (password.length < 6) {
      return res
        .status(400)
        .json({ error: "Password must be at least 6 characters long" });
    }

    // Check if user already exists
    const existingUser = await User.findByEmail(email);
    if (existingUser) {
      return res.status(400).json({ error: "Email already exists" });
    }

    if (await User.exists({ username })) {
      return res.status(400).json({ error: "This username is already taken" });
    }
    req.registration = { username, password, gender, email };
    next();
  } catch (error) {
    refuseRegistration(res, error);
  }
};

export const register = async (req, res) => {
  try {
    const { username, password, gender, email } = req.registration;

    // Without a way to send emails, people can sign up without confirming
    if (isEmailAvailable()) {
      try {
        await startSignup(req.registration);
      } catch (error) {
        console.error("Confirmation email error:", error.message);
        return res.status(503).json({
          error:
            "We could not send an email to this address. Check it, or try again later.",
        });
      }
      // The text is for older versions of the website, which do not know the code
      return res.status(403).json({
        error: "We sent you a code. Reload this page and sign in to enter it.",
        code: "EMAIL_NOT_CONFIRMED",
      });
    }

    // Create new user
    const user = new User({ username, password, gender, email });

    await user.save();
    await forgetSignup(email); // From when emails could be sent

    console.log(`✅ New user registered: ${user._id}`);

    res.status(201).json({
      user: user.toPublicJSON(),
      token: createToken(user),
    });
  } catch (error) {
    refuseRegistration(res, error);
  }
};
