import mongoose from "mongoose";
import bcrypt from "bcryptjs";

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: [true, "Username is required"],
      unique: true,
      trim: true,
      minlength: [3, "Username must be at least 3 characters"],
      maxlength: [30, "Username cannot exceed 30 characters"],
    },
    password: {
      type: String,
      required: [true, "Password is required"],
      minlength: [6, "Password must be at least 6 characters"],
    },
    // Increased to make all login tokens handed out before invalid
    tokenVersion: {
      type: Number,
      default: 0,
    },
    // Set while a "forgot password" link is valid
    passwordReset: {
      type: {
        tokenHash: String,
        requestedAt: Date,
        expiresAt: Date,
      },
      select: false,
    },
    gender: {
      type: String,
      required: [true, "Gender is required"],
      enum: ["male", "female", "other", "prefer-not-to-say"],
    },
    email: {
      type: String,
      unique: true,
      sparse: true, // Allow null/undefined values
      lowercase: true,
      match: [
        // Deliberately simple: no nested quantifiers, which can hang the
        // server on crafted input. Strict checks live in auth.schema.js.
        /^[^\s@]+@[^\s@]+$/,
        "Please enter a valid email",
      ],
    },
    avatar: {
      type: String,
      default: function () {
        return `https://api.dicebear.com/7.x/avataaars/svg?seed=${this.username}`;
      },
    },
    // Where the profile photo is stored, to delete it when it is replaced
    avatarPublicId: {
      type: String,
      select: false,
    },
    isOnline: {
      type: Boolean,
      default: false,
    },
    lastSeen: {
      type: Date,
      default: Date.now,
    },
    socketId: {
      type: String,
      default: null,
    },
    // User preferences
    preferences: {
      notifications: {
        type: Boolean,
        default: true,
      },
      sounds: {
        type: Boolean,
        default: true,
      },
      // Off: neither this person nor the people they write with see reads
      readReceipts: {
        type: Boolean,
        default: true,
      },
      micVolume: {
        type: Number,
        default: 80,
        min: 0,
        max: 100,
      },
      speakerVolume: {
        type: Number,
        default: 90,
        min: 0,
        max: 100,
      },
    },
    // People and groups whose messages send this person no notifications, by id
    muted: {
      type: [mongoose.Schema.Types.ObjectId],
      select: false,
    },
    // Activity tracking
    totalCalls: {
      type: Number,
      default: 0,
    },
    totalMessages: {
      type: Number,
      default: 0,
    },
    joinedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true, // Adds createdAt and updatedAt
  },
);

// Indexes for better query performance
userSchema.index({ isOnline: 1 });
userSchema.index({ lastSeen: -1 });
userSchema.index({ avatarPublicId: 1 }, { sparse: true });
userSchema.index({ muted: 1 }); // To forget deleted accounts
userSchema.index({ "passwordReset.tokenHash": 1 }, { sparse: true });

// Virtual for user's full profile
userSchema.virtual("profile").get(function () {
  return {
    id: this._id,
    username: this.username,
    email: this.email,
    avatar: this.avatar,
    isOnline: this.isOnline,
    lastSeen: this.lastSeen,
    joinedAt: this.joinedAt,
    totalCalls: this.totalCalls,
    totalMessages: this.totalMessages,
  };
});

// Hash password before saving
userSchema.pre("save", async function () {
  // Only hash the password if it has been modified (or is new)
  if (!this.isModified("password")) return;

  // Hash password with cost of 12
  this.password = await bcrypt.hash(this.password, 12);
});

// Methods
userSchema.methods.toJSON = function () {
  const user = this;
  const userObject = user.toObject();

  // Convert _id to id for frontend compatibility
  userObject.id = userObject._id;
  delete userObject._id;

  // Remove sensitive data
  delete userObject.password;
  delete userObject.passwordReset;
  delete userObject.avatarPublicId;
  delete userObject.tokenVersion;
  delete userObject.muted;
  delete userObject.socketId;
  delete userObject.__v;

  return userObject;
};

userSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

userSchema.methods.toPublicJSON = function () {
  return {
    id: this._id,
    username: this.username,
    avatar: this.avatar,
    gender: this.gender,
    online: this.isOnline,
    isOnline: this.isOnline,
    lastSeen: this.lastSeen,
    totalCalls: this.totalCalls,
    totalMessages: this.totalMessages,
    joinedAt: this.joinedAt,
  };
};

userSchema.methods.updateActivity = async function (type) {
  if (type === "call") {
    this.totalCalls += 1;
  } else if (type === "message") {
    this.totalMessages += 1;
  }
  this.lastSeen = new Date();
  await this.save();
};

// Static methods
userSchema.statics.findByUsername = function (username) {
  return this.findOne({ username: new RegExp(`^${username}$`, "i") });
};

userSchema.statics.findByEmail = function (email) {
  // Emails are stored lowercase, so an exact match is case-insensitive
  return this.findOne({ email: email.toLowerCase() });
};

// Ids of the people and groups this user muted
userSchema.statics.mutedBy = async function (userId) {
  const user = await this.findById(userId, "muted");
  return (user?.muted ?? []).map(String);
};

userSchema.statics.getOnlineUsers = function () {
  return this.find({ isOnline: true }).select("-socketId");
};

userSchema.statics.getUserStats = async function (userId) {
  const user = await this.findById(userId);
  if (!user) return null;

  return {
    totalCalls: user.totalCalls,
    totalMessages: user.totalMessages,
    joinedAt: user.joinedAt,
    lastSeen: user.lastSeen,
  };
};

const User = mongoose.model("User", userSchema);

export default User;
