import { z } from "zod";

export const updateProfileSchema = z
  .object({
    username: z
      .string()
      .trim()
      .min(3, "Username must be at least 3 characters long")
      .max(30, "Username cannot exceed 30 characters")
      .optional(),
    gender: z.enum(["male", "female", "other", "prefer-not-to-say"]).optional(),
    readReceipts: z.boolean().optional(),
  })
  .strict();
