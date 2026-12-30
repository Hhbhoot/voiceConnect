import Group from "../group/group.model.js";
import User from "../user/user.model.js";
import {
  deleteImage,
  isHopeless,
  isUploadAvailable,
} from "../../service/cloudinary.service.js";
import UnusedPhoto from "./unusedPhoto.model.js";

// Call this before a photo may become unused, so that it is not forgotten
const note = async (publicIds) => {
  const notes = publicIds.filter(Boolean).map((publicId) => ({
    updateOne: {
      filter: { publicId },
      update: { $set: { notedAt: new Date() } },
      upsert: true,
    },
  }));
  if (notes.length > 0) await UnusedPhoto.bulkWrite(notes);
};

export const deletePhoto = async (publicId) => {
  try {
    await deleteImage(publicId);
  } catch (error) {
    if (!isHopeless(error)) throw error;
  }
};

const isUsed = async (avatarPublicId) =>
  (await User.exists({ avatarPublicId })) ||
  (await Group.exists({ avatarPublicId }));

// Deletes the noted photos that nobody uses. Safe to repeat. What fails is tried
// again by the sweeps in user/deletion.service.js.
export const eraseUnusedPhotos = async (filter) => {
  if (!isUploadAvailable()) return;
  for (const { _id, publicId, notedAt } of await UnusedPhoto.find(filter)) {
    try {
      if (!(await isUsed(publicId))) await deletePhoto(publicId);
      // Unless it was noted again since
      await UnusedPhoto.deleteOne({ _id, notedAt });
    } catch (error) {
      // Never log the whole error: Cloudinary adds our key and secret to it
      console.error(
        "A photo could not be deleted yet:",
        error.message ?? error.error?.message,
      );
    }
  }
};

// Saves a change of the photo of a person or group, and deletes the photo that
// is not used any more. Resolves to what matched the filter as it was before, or
// null if nothing did. `newId` is where a new photo is stored.
export const changePhoto = async (Model, filter, update, newId) => {
  const publicIds = [newId];
  try {
    await note(publicIds);
    const current = await Model.findById(filter._id, "avatarPublicId");
    publicIds.push(current?.avatarPublicId);
    await note(publicIds);
    const before = await Model.findOneAndUpdate(filter, update, {
      new: false,
    }).select("+avatarPublicId");
    // It may have been changed on another device in between
    publicIds.push(before?.avatarPublicId);
    await note(publicIds);
    return before;
  } finally {
    // Also when it is unclear whether the change was saved: photos in use stay
    eraseUnusedPhotos({ publicId: { $in: publicIds.filter(Boolean) } }).catch(
      (error) => console.error("Photos could not be checked:", error.message),
    );
  }
};
