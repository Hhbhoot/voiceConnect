import Call from "./call.model.js";
import User from "../user/user.model.js";
import { isOnline } from "../shared/presence.js";
import { notifyDevices } from "../push/push.service.js";
import { isValidId } from "../shared/validate.js";

const MAX_BUFFERED_CANDIDATES = 100;

// Read when needed: .env is loaded after this module is imported
const ringTimeout = () => Number(process.env.CALL_RING_TIMEOUT_MS) || 30000;
const reconnectTimeout = () =>
  Number(process.env.CALL_RECONNECT_TIMEOUT_MS) || 15000;

// userId -> their current call. Both participants point to the same object, and
// a user can only be in one call at a time.
//
// call = {
//   id, caller, recipient    user ids
//   callerName
//   incoming                 "incoming-call" event, once it can be delivered
//   pushed                   whether closed devices were asked to ring
//   sockets                  { [userId]: socket id taking part in the call }
//   answeredAt               null while ringing
//   candidates               caller's ICE candidates, held until answered
//   timers                   { ring, [userId]: waiting for reconnect }
//   saved                    promise chain of database writes
// }
const currentCalls = new Map();

const otherUser = (call, userId) =>
  call.caller === userId ? call.recipient : call.caller;

const updateRecord = (call, update) => {
  call.saved = call.saved
    .then(() => Call.updateOne({ _id: call.id }, update))
    .catch((error) => console.error("Call record error:", error));
  return call.saved;
};

// Releases both users and records the outcome. Safe to call once per call.
const closeCall = (call, status) => {
  Object.values(call.timers).forEach(clearTimeout);
  for (const userId of [call.caller, call.recipient]) {
    if (currentCalls.get(userId) === call) currentCalls.delete(userId);
  }

  call.status = status;
  const endedAt = new Date();
  const duration = call.answeredAt
    ? Math.floor((endedAt - call.answeredAt) / 1000)
    : 0;
  updateRecord(call, { status, endedAt, duration });

  if (call.answeredAt) {
    User.updateMany(
      { _id: { $in: [call.caller, call.recipient] } },
      { $inc: { totalCalls: 1 } },
    ).catch((error) => console.error("Call count error:", error));
  }
  console.log(`📴 Call ${status}: ${duration}s`);
};

// Shared tag: a later notification about the call replaces the ringing one
const CALL_TAG = "voiceconnect-incoming-call";
const DAY = 24 * 60 * 60;

const pushRinging = async (io, call, isVideoCall) => {
  const reached = await notifyDevices(
    io,
    call.recipient,
    {
      type: "call",
      title: `${call.callerName} is calling`,
      body: `Tap to open this ${isVideoCall ? "video" : "voice"} call`,
      tag: CALL_TAG,
      url: "/dashboard",
    },
    { ttl: Math.ceil(ringTimeout() / 1000), topic: call.id },
  );
  call.pushed = reached > 0;

  // Reaching the devices took a moment: the call may be over already
  if (call.pushed && currentCalls.get(call.recipient) !== call) {
    if (call.status === "missed") pushMissed(io, call);
    else pushStopRinging(io, call);
  } else if (call.pushed && call.answeredAt) {
    pushStopRinging(io, call);
  }
  return call.pushed;
};

const pushMissed = (io, call) =>
  notifyDevices(
    io,
    call.recipient,
    {
      type: "missed-call",
      title: `Missed call from ${call.callerName}`,
      body: "Tap to see your call history",
      tag: CALL_TAG,
      url: "/history",
    },
    { ttl: DAY, topic: call.id },
  );

// Answered or declined on another device
const pushStopRinging = (io, call) =>
  notifyDevices(
    io,
    call.recipient,
    {
      type: "call-over",
      title: `Call from ${call.callerName}`,
      body: "Handled on another device",
      tag: CALL_TAG,
      url: "/history",
      silent: true,
    },
    { ttl: 60, topic: call.id, exceptDevice: call.handledOn },
  );

export default (io, socket) => {
  const userId = socket.userId;

  // The call this socket is taking part in, if any
  const ownCall = () => {
    const call = currentCalls.get(userId);
    return call?.sockets[userId] === socket.id ? call : null;
  };

  // A call that is ringing for this user, on any of their tabs
  const ringingCallFrom = (callerId) => {
    const call = currentCalls.get(userId);
    const isRinging = call && !call.answeredAt && call.recipient === userId;
    return isRinging && call.caller === callerId ? call : null;
  };

  // While ringing the recipient has no chosen socket yet: notify all their tabs
  const notifyOther = (call, event, data) => {
    const other = otherUser(call, userId);
    io.to(call.sockets[other] ?? other).emit(event, data);
  };

  const missCall = (call) => {
    closeCall(call, "missed");
    if (call.pushed) pushMissed(io, call);
  };

  // The app was opened while a call is ringing, e.g. from the notification
  socket.on("join", () => {
    const call = currentCalls.get(userId);
    if (call?.recipient === userId && !call.answeredAt && call.incoming) {
      socket.emit("incoming-call", call.incoming);
    }
  });

  // Start a call
  socket.on("call-user", async (data) => {
    const { targetUserId, offer, isVideoCall = false } = data || {};
    if (!isValidId(targetUserId) || targetUserId === userId) return;

    // Calling again after a page reload replaces the interrupted call
    const previous = currentCalls.get(userId);
    if (previous?.timers[userId]) {
      closeCall(previous, "ended");
      notifyOther(previous, "call-ended");
    }

    const record = new Call({
      caller: userId,
      recipient: targetUserId,
      status: "ringing",
      type: isVideoCall ? "video" : "voice",
      startedAt: new Date(),
    });

    if (currentCalls.has(userId) || currentCalls.has(targetUserId)) {
      socket.emit("call-unavailable", { reason: "busy" });
      record.status = "missed";
      record.endedAt = new Date();
      await record
        .save()
        .catch((error) => console.error("Call record error:", error));
      return;
    }

    const call = {
      id: record.id,
      caller: userId,
      recipient: targetUserId,
      callerName: socket.username,
      incoming: null,
      pushed: false,
      sockets: { [userId]: socket.id },
      answeredAt: null,
      candidates: [],
      timers: {},
      saved: record.save(),
    };
    // Reserve both users before waiting for anything
    currentCalls.set(userId, call);
    currentCalls.set(targetUserId, call);
    call.timers.ring = setTimeout(() => {
      missCall(call);
      socket.emit("call-unavailable", { reason: "no-answer" });
      io.to(targetUserId).emit("call-ended");
    }, ringTimeout());

    try {
      const [caller] = await Promise.all([User.findById(userId), call.saved]);
      // The caller may have hung up in the meantime
      if (currentCalls.get(userId) !== call) return;

      console.log(`📞 Call initiated by ${socket.username}`);
      call.incoming = {
        from: caller.toPublicJSON(),
        offer,
        callId: call.id,
        isVideoCall,
      };
      io.to(targetUserId).emit("incoming-call", call.incoming);

      // Also ring devices where the app is closed or in the background
      const pushed = await pushRinging(io, call, isVideoCall);
      const isRinging = currentCalls.get(userId) === call && !call.answeredAt;
      if (isRinging && !pushed && !isOnline(targetUserId)) {
        closeCall(call, "missed");
        socket.emit("call-unavailable", { reason: "offline" });
      }
    } catch (error) {
      console.error("Call user error:", error);
      if (currentCalls.get(userId) === call) {
        closeCall(call, "failed");
        socket.emit("call-unavailable", { reason: "error" });
      }
    }
  });

  socket.on("answer-call", (data) => {
    const { targetUserId, answer } = data || {};
    const call = ringingCallFrom(targetUserId);
    if (!call) {
      // The caller gave up, or another tab answered first
      socket.emit("call-ended");
      return;
    }

    clearTimeout(call.timers.ring);
    call.answeredAt = new Date();
    call.sockets[userId] = socket.id;
    call.handledOn = socket.data.deviceId;
    if (call.pushed) pushStopRinging(io, call);
    updateRecord(call, { status: "answered", answeredAt: call.answeredAt });

    console.log(`✅ Call answered`);
    notifyOther(call, "call-answered", { answer });
    call.candidates.forEach((candidate) =>
      socket.emit("ice-candidate", { candidate }),
    );
    call.candidates = [];
    // Stop ringing in this user's other tabs
    socket.to(userId).emit("call-ended");
  });

  socket.on("reject-call", (data) => {
    const call = ringingCallFrom(data?.targetUserId);
    if (!call) return;

    call.handledOn = socket.data.deviceId;
    closeCall(call, "rejected");
    if (call.pushed) pushStopRinging(io, call);
    notifyOther(call, "call-rejected");
    socket.to(userId).emit("call-ended");
  });

  socket.on("end-call", (data) => {
    const call = ownCall() ?? ringingCallFrom(data?.targetUserId);
    if (!call) return;

    let status = "ended";
    if (!call.answeredAt) {
      // The caller gave up, or the recipient accepted but could not connect
      // (for example, microphone access was denied)
      status = call.caller === userId ? "missed" : "failed";
      socket.to(userId).emit("call-ended");
    }
    if (status === "missed") missCall(call);
    else closeCall(call, status);
    notifyOther(call, "call-ended");
  });

  // ICE candidate exchange
  socket.on("ice-candidate", (data) => {
    const candidate = data?.candidate;
    const call = ownCall();
    if (!call || !candidate) return;

    if (call.answeredAt) {
      notifyOther(call, "ice-candidate", { candidate });
    } else if (call.candidates.length < MAX_BUFFERED_CANDIDATES) {
      call.candidates.push(candidate);
    }
  });

  // Audio and video flow directly between the users, so a call survives a short
  // loss of this connection. The client sends this once it has reconnected.
  socket.on("resume-call", () => {
    if (ownCall()) return; // Nothing was interrupted
    const call = currentCalls.get(userId);
    if (!call?.answeredAt) {
      socket.emit("call-ended");
      return;
    }
    clearTimeout(call.timers[userId]);
    delete call.timers[userId];
    call.sockets[userId] = socket.id;
  });

  socket.on("disconnect", () => {
    const call = ownCall();
    if (!call) return;

    if (!call.answeredAt) {
      missCall(call);
      notifyOther(call, "call-ended");
      return;
    }
    call.timers[userId] = setTimeout(() => {
      closeCall(call, "ended");
      notifyOther(call, "call-ended");
    }, reconnectTimeout());
  });
};
