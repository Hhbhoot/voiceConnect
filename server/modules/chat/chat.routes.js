import express from "express";
import * as chatController from "./chat.controller.js";
import {
  verifyToken,
  requireSelf,
  requireValidPartner,
} from "../../middleware/auth.js";

const router = express.Router();

// Conversation lists live in conversation.routes.js (/api/conversations)
const guards = [verifyToken, requireSelf, requireValidPartner];

router.get("/:userId/:partnerId", guards, chatController.getMessages);
router.post("/:userId/:partnerId/read", guards, chatController.markAsRead);

export default router;
