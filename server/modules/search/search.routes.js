import express from "express";
import { verifyToken } from "../../middleware/auth.js";
import { messageSearchLimiter } from "../../middleware/rateLimit.js";
import { searchMessages } from "./search.controller.js";

const router = express.Router();

// The words are sent in the body: addresses are logged
router.post("/messages", verifyToken, messageSearchLimiter, searchMessages);

export default router;
