import express from "express";
import { reportPerson } from "./report.controller.js";
import { verifyToken, requireValidPartner } from "../../middleware/auth.js";
import { reportLimiter } from "../../middleware/rateLimit.js";

const router = express.Router();

router.post(
  "/:partnerId",
  verifyToken,
  requireValidPartner,
  reportLimiter,
  reportPerson,
);

export default router;
