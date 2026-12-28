import mongoose from "mongoose";

export const REASONS = [
  "spam",
  "harassment",
  "inappropriate",
  "impersonation",
  "other",
];

const user = {
  type: mongoose.Schema.Types.ObjectId,
  ref: "User",
  required: true,
};

// Someone told us about another person, who is never told
const reportSchema = new mongoose.Schema(
  {
    reporter: user,
    reported: user,
    // As they were then: both can be changed
    reporterName: String,
    reportedName: String,
    reason: { type: String, enum: REASONS, required: true },
    details: { type: String, maxlength: 1000 },
    // The latest messages between the two as the reporter saw them, if they
    // chose to include them. A copy, as they can be deleted.
    messages: [
      {
        _id: false,
        id: String,
        sender: mongoose.Schema.Types.ObjectId,
        type: { type: String },
        content: String,
        caption: String,
        isDeleted: Boolean,
        url: String,
        sentAt: Date,
      },
    ],
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export default mongoose.model("Report", reportSchema);
