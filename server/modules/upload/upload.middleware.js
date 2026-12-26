import multer from "multer";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Define uploads directory relative to this file (modules/upload/ -> ../../uploads)
import os from "os";

// Define uploads directory relative to this file (modules/upload/ -> ../../uploads)
const tempDir = os.tmpdir();

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, tempDir);
  },
  filename: (req, file, cb) => {
    // Generate unique filename
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(
      null,
      file.fieldname + "-" + uniqueSuffix + path.extname(file.originalname),
    );
  },
});

const fileFilter = (req, file, cb) => {
  // Allow only image files
  if (file.mimetype.startsWith("image/")) {
    cb(null, true);
  } else {
    cb(new Error("Only image files are allowed!"), false);
  }
};

export const uploadImage = multer({
  storage: storage,
  fileFilter: fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit
  },
});

export const uploadAudio = multer({
  storage: storage,
  fileFilter: (req, file, cb) => {
    // Allow only audio files
    if (file.mimetype.startsWith("audio/")) {
      cb(null, true);
    } else {
      cb(new Error("Only audio files are allowed!"), false);
    }
  },
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit for audio
  },
});

// Profile photos: the app sends a square JPEG, but other common formats are
// accepted too. No SVG: it can contain scripts.
const avatarUploader = multer({
  storage,
  fileFilter: (req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    cb(null, allowed.includes(file.mimetype));
  },
  limits: { fileSize: 5 * 1024 * 1024 },
}).single("avatar");

// Answers with a message the app can show, instead of a server error page
export const uploadAvatarFile = (req, res, next) =>
  avatarUploader(req, res, (error) => {
    if (error?.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ error: "The photo must be under 5 MB" });
    }
    if (error) {
      return res.status(400).json({ error: "The photo could not be read" });
    }
    if (!req.file) {
      return res.status(400).json({ error: "Choose a JPG, PNG or WebP photo" });
    }
    next();
  });
