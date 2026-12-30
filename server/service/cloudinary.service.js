import fs from "fs/promises";
import cloudinary from "../config/cloudinary.js";

// Files in a chat are kept per user: the app tells the server which file belongs
// to a message, so this is what shows that it is the user's own
const chatFolder = (userId) => `voiceconnect/chat/${userId}`;

const uploadFile = async (file, resourceType, userId) => {
  try {
    const result = await cloudinary.uploader.upload(file.path, {
      folder: chatFolder(userId),
      resource_type: resourceType,
    });
    return result;
  } catch (error) {
    throw error;
  } finally {
    // storage cleanup
    try {
      await fs.unlink(file.path);
    } catch (unlinkError) {
      console.error("Error deleting file:", unlinkError);
    }
  }
};

// Uploads need these three settings on the server
export const isUploadAvailable = () =>
  Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET,
  );

// A square profile photo, cropped around the face when there is one
export const uploadAvatar = async (file) => {
  try {
    return await cloudinary.uploader.upload(file.path, {
      folder: "voiceconnect/avatars",
      resource_type: "image",
      transformation: [
        { width: 512, height: 512, crop: "fill", gravity: "face" },
      ],
    });
  } finally {
    await fs.unlink(file.path).catch(() => {});
  }
};

export const deleteImage = (publicId) =>
  cloudinary.uploader.destroy(publicId, {
    resource_type: "image",
    invalidate: true, // Also the copies kept close to users
  });

export const uploadImage = async (file, userId) => {
  return uploadFile(file, "image", userId);
};

export const uploadAudio = async (file, userId) => {
  return uploadFile(file, "video", userId); // Cloudinary treats audio as video
};

// Deletes the photo or recording of a message this user sent. Files from before
// there were folders per user stay.
export const deleteChatFile = async (userId, { type, attachment }) => {
  const id = attachment?.url?.match(
    /\/chat\/[0-9a-f]{24}\/([\w-]+)\.\w+$/,
  )?.[1];
  if (!id || !attachment.url.includes(`/${chatFolder(userId)}/`)) return;
  await cloudinary.uploader.destroy(`${chatFolder(userId)}/${id}`, {
    resource_type: type === "voice" ? "video" : "image",
    invalidate: true, // Also the copies kept close to users
  });
};

// Cloudinary answers this for a file it can never delete: trying again is no use
export const isHopeless = ({ http_code }) =>
  http_code === 400 || http_code === 404;

const MAX_ROUNDS = 100;

// Deletes everything this user ever sent or uploaded for a chat. Files from
// before there were folders per user stay.
export const deleteChatFiles = async (userId) => {
  for (const resourceType of ["image", "video"]) {
    // A large folder takes more than one request
    for (let round = 0; ; round++) {
      if (round === MAX_ROUNDS) throw new Error("Too many files to delete");
      const { partial } = await cloudinary.api.delete_resources_by_prefix(
        `${chatFolder(userId)}/`,
        { resource_type: resourceType, invalidate: true },
      );
      if (!partial) break;
    }
  }
};
