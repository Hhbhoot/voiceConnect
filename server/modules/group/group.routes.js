import express from "express";
import * as groupController from "./group.controller.js";
import * as messageController from "./groupMessage.controller.js";
import { verifyToken } from "../../middleware/auth.js";
import {
  addMembersLimiter,
  createGroupLimiter,
} from "../../middleware/rateLimit.js";

const router = express.Router();

router.use(verifyToken);
router.get("/", groupController.getGroups);
router.post(
  "/",
  groupController.returnCreated,
  createGroupLimiter,
  groupController.createGroup,
);
router.post("/:groupId/members", addMembersLimiter, groupController.addMembers);
router.delete("/:groupId/members/:userId", groupController.removeMember);
router.put("/:groupId/members/:userId/admin", groupController.makeAdmin);
router.delete("/:groupId/members/:userId/admin", groupController.dismissAdmin);

router.get("/:groupId/messages", groupController.getMessages);
const message = "/:groupId/messages/:messageId";
router.patch(message, messageController.editMessage);
router.delete(message, messageController.deleteForEveryone);
router.delete(`${message}/for-me`, messageController.deleteForMe);
router.put(`${message}/reaction`, messageController.react);
router.delete(`${message}/reaction`, messageController.removeReaction);
router.get(`${message}/readers`, messageController.getReaders);

export default router;
