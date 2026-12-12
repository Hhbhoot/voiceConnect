import express from "express";
import * as chatController from "./chat.controller.js";
import { verifyToken, requireSelf } from "../../middleware/auth.js";

const router = express.Router();

router.get(
  "/:userId",
  verifyToken,
  requireSelf,
  chatController.getConversations,
);

export default router;
