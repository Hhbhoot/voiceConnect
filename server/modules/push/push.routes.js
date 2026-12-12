import express from "express";
import * as pushController from "./push.controller.js";
import { verifyToken } from "../../middleware/auth.js";

const router = express.Router();

router.use(verifyToken);
router.get("/key", pushController.getPublicKey);
router.post("/subscriptions", pushController.subscribe);
router.delete("/subscriptions/:deviceId", pushController.unsubscribe);

export default router;
