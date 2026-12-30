import mongoose from "mongoose";

// A stored photo of a person or group that may not be in use, and is deleted if
// so. See unusedPhotos.service.js.
const unusedPhotoSchema = new mongoose.Schema({
  publicId: { type: String, required: true, unique: true },
  notedAt: { type: Date, required: true },
});

export default mongoose.model("UnusedPhoto", unusedPhotoSchema);
