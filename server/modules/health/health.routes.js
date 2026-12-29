import express from "express";
import mongoose from "mongoose";

const DATABASE_TIMEOUT = 3000;

const router = express.Router();

// For monitoring services: open to everyone, so it gives no details
router.get("/", async (req, res) => {
  res.set("Cache-Control", "no-store");
  let timeout;
  try {
    // Without a connection, the ping would wait much longer for one
    await Promise.race([
      mongoose.connection.db.admin().ping(),
      new Promise((resolve, reject) => {
        timeout = setTimeout(
          () => reject(new Error("no answer in time")),
          DATABASE_TIMEOUT,
        );
      }),
    ]);
    res.json({ status: "ok" });
  } catch (error) {
    console.error("Health check: database problem:", error.message);
    res.status(503).json({ status: "error" });
  } finally {
    clearTimeout(timeout);
  }
});

export default router;
