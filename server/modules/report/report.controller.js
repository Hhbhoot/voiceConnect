import { z, ZodError } from "zod";
import Report, { REASONS } from "./report.model.js";
import Message from "../chat/message.model.js";
import User from "../user/user.model.js";
import { sendReportEmail } from "../../service/email.service.js";

const MAX_MESSAGES = 20;

const reportSchema = z.object({
  reason: z.enum(REASONS, { error: "Choose a reason" }),
  details: z
    .string()
    .trim()
    .max(1000, "Write up to 1000 characters")
    .default(""),
  includeMessages: z.boolean().default(false),
});

const copyMessages = async (userId, partnerId) => {
  const messages = await Message.getConversation(userId, partnerId, {
    limit: MAX_MESSAGES,
  });
  return messages.reverse().map((message) => {
    const { id, sender, type, content, attachment, isDeleted, createdAt } =
      message.toJSONFor(userId);
    return {
      id,
      sender: sender?.id,
      type,
      content,
      caption: attachment?.caption,
      isDeleted,
      url: attachment?.url,
      sentAt: createdAt,
    };
  });
};

export const reportPerson = async (req, res) => {
  try {
    const { reason, details, includeMessages } = reportSchema.parse(
      req.body ?? {},
    );
    const partnerId = req.params.partnerId.toLowerCase();
    if (partnerId === req.user.id) {
      return res.status(400).json({ error: "You cannot report yourself" });
    }
    const reported = await User.findById(partnerId);
    if (!reported) {
      return res.status(404).json({ error: "This user no longer exists" });
    }

    const report = await Report.create({
      reporter: req.user._id,
      reported: reported._id,
      reporterName: req.user.username,
      reportedName: reported.username,
      reason,
      details,
      messages: includeMessages
        ? await copyMessages(req.user.id, partnerId)
        : [],
    });
    res.status(201).json({ message: "Reported" });

    console.log(`🚩 New report: ${report.id}`);
    sendReportEmail(report).catch((error) =>
      console.error("Report email error:", error.message),
    );
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({ error: error.issues[0].message });
    }
    console.error("Report error:", error);
    res.status(500).json({ error: "The report could not be sent" });
  }
};
