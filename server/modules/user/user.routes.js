import express from "express";
import * as userController from "./user.controller.js";
import * as profileController from "./profile.controller.js";
import { verifyToken, requireSelf } from "../../middleware/auth.js";
import { uploadAvatarFile } from "../upload/upload.middleware.js";

const router = express.Router();

router.get("/", verifyToken, userController.getUsers);

// The signed-in person's own profile
router.get("/me", verifyToken, profileController.getProfile);
router.patch("/me", verifyToken, profileController.updateProfile);
router.put(
  "/me/avatar",
  verifyToken,
  profileController.requireUploads,
  uploadAvatarFile,
  profileController.setAvatar,
);
router.delete("/me/avatar", verifyToken, profileController.removeAvatar);
router.get(
  "/stats/:userId",
  verifyToken,
  requireSelf,
  userController.getUserStats,
);

export default router;
