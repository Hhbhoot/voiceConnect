import express from "express";
import * as contactController from "./contact.controller.js";
import { verifyToken, requireValidPartner } from "../../middleware/auth.js";
import {
  contactRequestLimiter,
  contactSearchLimiter,
} from "../../middleware/rateLimit.js";

const router = express.Router();

router.use(verifyToken);
router.get("/requests", contactController.getRequests);
router.get("/search", contactSearchLimiter, contactController.search);
router.put(
  "/:partnerId",
  requireValidPartner,
  contactRequestLimiter,
  contactController.requestContact,
);
router.post(
  "/:partnerId/accept",
  requireValidPartner,
  contactController.acceptRequest,
);
router.post(
  "/:partnerId/decline",
  requireValidPartner,
  contactController.declineRequest,
);
router.delete(
  "/:partnerId",
  requireValidPartner,
  contactController.withdrawRequest,
);

export default router;
