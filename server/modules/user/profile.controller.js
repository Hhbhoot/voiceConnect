import { ZodError } from "zod";
import User from "./user.model.js";
import { updateProfileSchema } from "./profile.schema.js";
import { announceProfile } from "./profile.service.js";
import {
  deleteImage,
  isUploadAvailable,
  uploadAvatar,
} from "../../service/cloudinary.service.js";

// What the signed-in person may see of their own account
const toProfile = (user) => ({
  ...user.toPublicJSON(),
  email: user.email,
  readReceipts: user.preferences.readReceipts,
});

export const getProfile = (req, res) => {
  res.json(toProfile(req.user));
};

export const updateProfile = async (req, res) => {
  try {
    const { readReceipts, ...changes } = updateProfileSchema.parse(req.body);
    Object.assign(req.user, changes);
    if (readReceipts !== undefined) {
      req.user.preferences.readReceipts = readReceipts;
    }
    const isNameChanged = req.user.isModified("username");
    await req.user.save();
    // Others are not told about any other change
    if (isNameChanged) announceProfile(req.app.get("io"), req.user);
    res.json(toProfile(req.user));
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({ error: error.issues[0].message });
    }
    if (error.code === 11000) {
      return res.status(409).json({ error: "This username is already taken" });
    }
    console.error("Update profile error:", error);
    res.status(500).json({ error: "The profile could not be saved" });
  }
};

// The previous photo is removed from storage after the new one is saved
const replaceAvatar = async (req, res, avatar, avatarPublicId) => {
  const user = await User.findById(req.user._id).select("+avatarPublicId");
  const previous = user.avatarPublicId;
  user.avatar = avatar;
  user.avatarPublicId = avatarPublicId;
  await user.save();

  if (previous) {
    deleteImage(previous).catch((error) =>
      console.error("Old photo could not be deleted:", error.message),
    );
  }
  announceProfile(req.app.get("io"), user);
  res.json(toProfile(user));
};

export const setAvatar = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "Choose a photo to upload" });
    }
    const result = await uploadAvatar(req.file);
    // Cloudinary can answer an error without saying so
    if (!result?.secure_url || !result.public_id) {
      throw new Error("Cloudinary returned no photo address");
    }
    try {
      await replaceAvatar(req, res, result.secure_url, result.public_id);
    } catch (error) {
      // The account may have been deleted during the upload
      await deleteImage(result.public_id);
      throw error;
    }
  } catch (error) {
    console.error("Profile photo error:", error.message);
    res.status(500).json({ error: "The photo could not be uploaded" });
  }
};

export const removeAvatar = async (req, res) => {
  try {
    // Empty: the app shows the person's initials instead
    await replaceAvatar(req, res, "", undefined);
  } catch (error) {
    console.error("Remove profile photo error:", error.message);
    res.status(500).json({ error: "The photo could not be removed" });
  }
};

// Before the upload, so that nothing is stored when uploads are not set up
export const requireUploads = (req, res, next) => {
  if (!isUploadAvailable()) {
    return res
      .status(503)
      .json({ error: "Photo uploads are not available right now." });
  }
  next();
};
