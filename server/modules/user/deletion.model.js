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
    // Photos and recordings others sent to this user. Kept here, as the messages
    // that say where they are go first.
    files: [
      {
        _id: false,
        sender: mongoose.Schema.Types.ObjectId,
        type: { type: String },
        url: String,
      },
    ],
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export default mongoose.model("Deletion", deletionSchema);
