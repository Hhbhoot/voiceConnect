import fs from "fs/promises";
import cloudinary from "../config/cloudinary.js";

const uploadFile = async (file, resourceType) => {
  try {
    const result = await cloudinary.uploader.upload(file.path, {
      folder: "voiceconnect",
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
  cloudinary.uploader.destroy(publicId, { resource_type: "image" });

export const uploadImage = async (file) => {
  return uploadFile(file, "image");
};

export const uploadAudio = async (file) => {
  return uploadFile(file, "video"); // Cloudinary treats audio as video
};
