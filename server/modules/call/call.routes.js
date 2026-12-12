import express from "express";
import * as callController from "./call.controller.js";
import { verifyToken, requireSelf } from "../../middleware/auth.js";

const router = express.Router();

router.get("/ice-servers", verifyToken, callController.getIceServers);
router.get("/:userId", verifyToken, requireSelf, callController.getCallHistory);
router.delete(
  "/:userId",
  verifyToken,
  requireSelf,
  callController.clearCallHistory,
);

export default router;
