import express from "express";
import * as muteController from "./mute.controller.js";
import { verifyToken } from "../../middleware/auth.js";

const router = express.Router();

// Of a person or a group, by its id
router.use(verifyToken);
router.get("/", muteController.getMuted);
router.put("/:chatId", muteController.mute);
router.delete("/:chatId", muteController.unmute);

export default router;
