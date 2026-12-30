import { toGif } from "./gif.js";

// The file or GIF of a message, as it is stored
export const attachmentFields = {
  filename: String,
  originalName: String,
  mimeType: String,
  size: Number,
  url: { type: String, maxlength: [500, "This file cannot be sent"] },
  publicId: { type: String, maxlength: [500, "This file cannot be sent"] },
  caption: {
    type: String,
    maxlength: [1000, "The caption cannot exceed 1000 characters"],
  },
  duration: Number, // Voice messages, in seconds
  width: Number, // GIFs, in pixels
  height: Number,
};

// An address that is no text is refused when the message is saved
const fileName = (url) =>
  typeof url === "string" ? url.split("/").pop() : undefined;

// Attachment details by message type. The URL comes from the upload API.
export const toAttachment = (message) => {
  if (message.type === "gif") return toGif(message);
  if (message.type === "image" && message.imageUrl) {
    return {
      url: message.imageUrl,
      caption: message.caption,
      filename: fileName(message.imageUrl),
      mimeType: "image/jpeg", // Default, could be determined from URL
      originalName: "shared_image.jpg",
      publicId: message.publicId,
    };
  }
  if (message.type === "voice" && message.audioUrl) {
    return {
      url: message.audioUrl,
      duration: message.duration,
      filename: fileName(message.audioUrl),
      mimeType: "audio/webm", // Default, could be determined from URL
      originalName: "voice_message.webm",
      publicId: message.publicId,
    };
  }
  return undefined;
};

// The same details as the app gets them
export const fromAttachment = (type, attachment) => ({
  imageUrl: type === "image" ? attachment?.url : undefined,
  caption: type === "image" ? attachment?.caption : undefined,
  audioUrl: type === "voice" ? attachment?.url : undefined,
  duration: type === "voice" ? attachment?.duration : undefined,
  gifUrl: type === "gif" ? attachment?.url : undefined,
  width: type === "gif" ? attachment?.width : undefined,
  height: type === "gif" ? attachment?.height : undefined,
});
