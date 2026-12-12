import { z } from "zod";

export const registerSchema = z.object({
  username: z
    .string()
    .min(3, "Username must be at least 3 characters long")
    .max(30, "Username cannot exceed 30 characters"),
  password: z.string().min(6, "Password must be at least 6 characters long"),
  gender: z.enum(["male", "female", "other", "prefer-not-to-say"]),
  email: z
    .string()
    .max(254, "Email address is too long")
    .email("Invalid email address"),
});

export const loginSchema = z.object({
  email: z
    .string()
    .max(254, "Email address is too long")
    .email("Invalid email address"),
  password: z.string().min(6, "Password must be at least 6 characters long"),
});
