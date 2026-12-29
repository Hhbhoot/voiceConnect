import mongoose from "mongoose";

// Someone who signed up and still has to confirm their email address. The
// account is only created then, so this reserves neither the name nor the
// address, and signing up again replaces it.
const signupSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true },
  username: { type: String, required: true },
  password: { type: String, required: true }, // Hashed
  gender: { type: String, required: true },
  codeHash: { type: String, required: true },
  codeExpiresAt: { type: Date, required: true },
  attempts: { type: Number, default: 0 }, // With this code
  // MongoDB deletes it by itself after this
  expiresAt: { type: Date, required: true, expires: 0 },
});

export default mongoose.model("Signup", signupSchema);
