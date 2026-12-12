import express from "express";
import * as userController from "./user.controller.js";
import { verifyToken, requireSelf } from "../../middleware/auth.js";

const router = express.Router();

router.get("/", verifyToken, userController.getUsers);
router.get(
  "/stats/:userId",
  verifyToken,
  requireSelf,
  userController.getUserStats,
);

export default router;
