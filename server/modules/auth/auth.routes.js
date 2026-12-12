import express from "express";
import * as authController from "./auth.controller.js";
import {
  loginAccountLimiter,
  loginIpLimiter,
  registerLimiter,
} from "../../middleware/rateLimit.js";

const router = express.Router();

router.post(
  "/login",
  loginIpLimiter,
  loginAccountLimiter,
  authController.login,
);
router.post("/register", registerLimiter, authController.register);

export default router;
