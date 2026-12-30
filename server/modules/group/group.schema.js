import { z } from "zod";
import { isValidId } from "../shared/validate.js";
import { MAX_MEMBERS, MAX_NAME_LENGTH } from "./group.model.js";

export const createGroupSchema = z.object({
  name: z
    .string({ error: "Give the group a name" })
    .trim()
    .min(1, "Give the group a name")
    // As the app and the database count: an emoji is two or more
    .refine(
      (name) => name.length <= MAX_NAME_LENGTH,
      `Use up to ${MAX_NAME_LENGTH} characters`,
    ),
  // Without the person who creates it
  memberIds: z
    .array(
      z
        .string()
        .refine(isValidId, "Invalid user id")
        .transform((id) => id.toLowerCase()),
      { error: "Choose who is in the group" },
    )
    .min(1, "Choose at least one person")
    .max(MAX_MEMBERS - 1, `A group can have up to ${MAX_MEMBERS} people`),
  clientId: z.string().max(64).optional(),
});
