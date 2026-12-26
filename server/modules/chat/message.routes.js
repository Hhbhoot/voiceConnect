import express from "express";
import { verifyToken } from "../../middleware/auth.js";
import * as messageController from "./message.controller.js";

const router = express.Router();
router.use(verifyToken);

router.patch("/:messageId", messageController.editMessage);
router.delete("/:messageId", messageController.deleteForEveryone);
router.put("/:messageId/reaction", messageController.react);
router.delete("/:messageId/reaction", messageController.removeReaction);
router.delete("/:messageId/for-me", messageController.deleteForMe);

export default router;
