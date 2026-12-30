import mongoose from "mongoose";

// A stored group photo that may not be in use, and is deleted if so. See
// eraseUnusedPhotos in group.service.js.
const groupPhotoSchema = new mongoose.Schema({
  publicId: { type: String, required: true, unique: true },
  notedAt: { type: Date, required: true },
});

export default mongoose.model("GroupPhoto", groupPhotoSchema);
