import express from "express";
import * as groupController from "./group.controller.js";
import { verifyToken } from "../../middleware/auth.js";
import { createGroupLimiter } from "../../middleware/rateLimit.js";

const router = express.Router();

router.use(verifyToken);
router.get("/", groupController.getGroups);
router.post(
  "/",
  groupController.returnCreated,
  createGroupLimiter,
  groupController.createGroup,
);
router.get("/:groupId/messages", groupController.getMessages);

export default router;
