import { z } from "zod";

export const deleteAccountSchema = z.object({
  password: z
    .string({ error: "Enter your password" })
    .min(1, "Enter your password")
    .max(200, "The password is not correct"),
});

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
