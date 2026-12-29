import express from "express";
import * as authController from "./auth.controller.js";
import * as passwordResetController from "./passwordReset.controller.js";
import { confirmEmail, resendCode } from "./confirmEmail.controller.js";
import { changePassword } from "./changePassword.controller.js";
import { verifyToken } from "../../middleware/auth.js";
import {
  changePasswordLimiter,
  confirmationEmailLimiter,
  confirmEmailLimiter,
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
router.post(
  "/register",
  registerLimiter,
  confirmationEmailLimiter,
  authController.register,
);
router.post("/confirm-email", confirmEmailLimiter, confirmEmail);
router.post(
  "/resend-code",
  registerLimiter,
  confirmationEmailLimiter,
  resendCode,
);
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

router.post(
  "/change-password",
  verifyToken,
  changePasswordLimiter,
  changePassword,
);

export default router;
