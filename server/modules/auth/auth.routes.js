import express from "express";
import * as authController from "./auth.controller.js";
import * as passwordResetController from "./passwordReset.controller.js";
import {
  forgotPasswordLimiter,
  loginAccountLimiter,
  loginIpLimiter,
  registerLimiter,
  resetPasswordLimiter,
} from "../../middleware/rateLimit.js";

const router = express.Router();

router.post(
  "/login",
  loginIpLimiter,
  loginAccountLimiter,
  authController.login,
);
router.post("/register", registerLimiter, authController.register);
router.post(
  "/forgot-password",
  forgotPasswordLimiter,
  passwordResetController.forgotPassword,
);
router.post(
  "/reset-password",
  resetPasswordLimiter,
  passwordResetController.resetPassword,
);

export default router;
