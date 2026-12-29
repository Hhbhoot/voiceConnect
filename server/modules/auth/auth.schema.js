import { z } from "zod";

const email = z
  .string()
  .max(254, "Email address is too long")
  .email("Invalid email address");

const password = z
  .string()
  .min(6, "Password must be at least 6 characters long")
  .max(200, "Password is too long");

export const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters long")
    .max(30, "Username cannot exceed 30 characters"),
  password,
  gender: z.enum(["male", "female", "other", "prefer-not-to-say"]),
  email,
});

export const loginSchema = z.object({ email, password });

export const confirmEmailSchema = loginSchema.extend({
  code: z
    .string({ error: "Enter the 6 digits from the email" })
    .regex(/^\d{6}$/, "Enter the 6 digits from the email"),
});

export const forgotPasswordSchema = z.object({ email });

export const resetPasswordSchema = z.object({
  token: z.string().max(100),
  password,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password").max(200),
  newPassword: password,
  deviceId: z
    .string()
    .regex(/^[0-9a-f]{32}$/)
    .optional(),
});
