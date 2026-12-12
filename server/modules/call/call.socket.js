import Call from "./call.model.js";
import User from "../user/user.model.js";
import { isOnline } from "../shared/presence.js";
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

    let unavailable = null;
    if (currentCalls.has(userId) || currentCalls.has(targetUserId)) {
      unavailable = "busy";
    } else if (!isOnline(targetUserId)) {
      unavailable = "offline";
    }

    if (unavailable) {
      socket.emit("call-unavailable", { reason: unavailable });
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
      closeCall(call, "missed");
      socket.emit("call-unavailable", { reason: "no-answer" });
      io.to(targetUserId).emit("call-ended");
    }, ringTimeout());

    try {
      const [caller] = await Promise.all([User.findById(userId), call.saved]);
      // The caller may have hung up in the meantime
      if (currentCalls.get(userId) !== call) return;

      console.log(`📞 Call initiated by ${socket.username}`);
      io.to(targetUserId).emit("incoming-call", {
        from: caller.toPublicJSON(),
        offer,
        callId: call.id,
        isVideoCall,
      });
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

    closeCall(call, "rejected");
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
    closeCall(call, status);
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
      closeCall(call, "missed");
      notifyOther(call, "call-ended");
      return;
    }
    call.timers[userId] = setTimeout(() => {
      closeCall(call, "ended");
      notifyOther(call, "call-ended");
    }, reconnectTimeout());
  });
};
