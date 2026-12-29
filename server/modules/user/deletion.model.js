import mongoose from "mongoose";

// A deleted account of which the data still has to be erased, see
// deletion.service.js
const deletionSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      unique: true,
    },
    avatarPublicId: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export default mongoose.model("Deletion", deletionSchema);
