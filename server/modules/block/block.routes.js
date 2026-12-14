import express from "express";
import * as blockController from "./block.controller.js";
import { verifyToken, requireValidPartner } from "../../middleware/auth.js";

const router = express.Router();

router.use(verifyToken);
router.get("/", blockController.getBlocked);
router.put("/:partnerId", requireValidPartner, blockController.block);
router.delete("/:partnerId", requireValidPartner, blockController.unblock);

export default router;
