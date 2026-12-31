import express from "express";
import { createServer } from "http";
import cors from "cors";
import dotenv from "dotenv";
import mongoose from "mongoose";
import path from "path";
import morgan from "morgan";
import { fileURLToPath } from "url";
import connectDatabase from "./config/database.js";

// Modules
import authRoutes from "./modules/auth/auth.routes.js";
import { startDeletionSweeps } from "./modules/user/deletion.service.js";
import userRoutes from "./modules/user/user.routes.js";
import chatRoutes from "./modules/chat/chat.routes.js";
import conversationRoutes from "./modules/chat/conversation.routes.js";
import blockRoutes from "./modules/block/block.routes.js";
import contactRoutes from "./modules/contact/contact.routes.js";
import { addExistingContacts } from "./modules/contact/contact.migration.js";
import groupRoutes from "./modules/group/group.routes.js";
import healthRoutes from "./modules/health/health.routes.js";
import muteRoutes from "./modules/mute/mute.routes.js";
import callRoutes from "./modules/call/call.routes.js";
import messageRoutes from "./modules/chat/message.routes.js";
import reportRoutes from "./modules/report/report.routes.js";
import searchRoutes from "./modules/search/search.routes.js";
import uploadRoutes from "./modules/upload/upload.routes.js";
import pushRoutes from "./modules/push/push.routes.js";
import { getVapidDetails } from "./modules/push/push.service.js";
import { InitializeSocket } from "./socket.js";
import { handleErrors } from "./middleware/errors.js";
import { startAlerts } from "./service/alerts.service.js";
import { resetPresence } from "./modules/shared/presence.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables
dotenv.config();
const hasAlerts = startAlerts();

const app = express();
const server = createServer(app);
const io = InitializeSocket(server);
app.set("io", io); // For request handlers

// Number of reverse proxies in front of this server, needed to see each
// visitor's real IP for rate limiting. Most hosting platforms use one.
const defaultProxyHops = process.env.NODE_ENV === "production" ? 1 : 0;
app.set(
  "trust proxy",
  Number(process.env.TRUST_PROXY_HOPS || defaultProxyHops),
);

app.use(
  cors({
    origin: process.env.ALLOWED_ORIGINS?.split(",") || "*",
    credentials: true,
  }),
);
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Without what follows the "?", such as the name someone searches for
morgan.token("url", (req) => req.originalUrl.split("?")[0]);
app.use(morgan("dev"));
// Serve static files (uploaded images)
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

console.log("🚀 Starting VoiceConnect Backend Server...");

// Only says that the server runs; /api/health also checks the database
app.get("/", (req, res) => {
  res.json({
    message: "VoiceConnect Backend Server is running!",
    database: "MongoDB",
    timestamp: new Date().toISOString(),
    features: ["Chat", "Voice Calls", "Notifications", "Persistent Data"],
  });
});

// API Routes
app.use("/api/health", healthRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/conversations", conversationRoutes);
app.use("/api/messages", messageRoutes);
app.use("/api/blocks", blockRoutes);
app.use("/api/contacts", contactRoutes);
app.use("/api/groups", groupRoutes);
app.use("/api/mutes", muteRoutes);
app.use("/api/calls", callRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/search", searchRoutes);
app.use("/api/upload", uploadRoutes);
app.use("/api/push", pushRoutes);
app.use(handleErrors);

const PORT = process.env.PORT || 3001;

// Nobody may connect before the contacts are there: their messages would be
// refused
await connectDatabase();
// The indexes also prevent duplicates, such as a message that is sent twice
await Promise.all(
  Object.values(mongoose.models).map((model) =>
    model
      .init()
      .catch((error) =>
        console.error(`❌ Indexes of ${model.modelName}:`, error),
      ),
  ),
);
try {
  await addExistingContacts();
} catch (error) {
  console.error("❌ Contacts could not be added:", error);
  process.exit(1);
}
// Once more for chats started on the previous server while it was replaced
setTimeout(
  () =>
    addExistingContacts().catch((error) =>
      console.error("Contacts could not be added:", error),
    ),
  Number(process.env.CONTACTS_RECHECK_MS) || 5 * 60 * 1000,
).unref();
startDeletionSweeps();
resetPresence().catch((error) => console.error("Presence reset error:", error));

server.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 VoiceConnect Backend Server running on:`);
  console.log(`   - Local:   http://localhost:${PORT}`);
  console.log(`   - Network: http://[YOUR_IP]:${PORT}`);
  console.log(`📡 Socket.io server ready for connections`);
  console.log(`🎯 API endpoints available at /api/*`);
  console.log(`💬 Chat with notifications enabled`);
  console.log(`📄 MongoDB integration active`);
  console.log(
    getVapidDetails()
      ? `🔔 Push notifications enabled`
      : `🔕 Push notifications are off: VAPID keys are not set`,
  );
  console.log(
    hasAlerts
      ? `🚨 Error alerts enabled`
      : `🚨 Error alerts are off: they need ALERT_EMAIL and email`,
  );
});
