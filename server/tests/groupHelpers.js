import assert from "node:assert/strict";
import mongoose from "mongoose";
import { request } from "./helpers.js";

export const createGroup = async (account, people, body) => {
  const response = await request("/api/groups", {
    token: account.token,
    body: {
      name: "Weekend",
      memberIds: people.map(({ user }) => user.id),
      ...body,
    },
  });
  assert.equal(response.status, 201);
  return response.json();
};

export const send = (socket, group, message) =>
  socket.timeout(3000).emitWithAck("send-group-message", {
    groupId: group.id,
    message: { type: "text", content: "hi", ...message },
  });

// Status and answer of a request below /api/groups
export const call = async (account, method, path, body) => {
  const response = await request(`/api/groups${path}`, {
    token: account.token,
    method,
    body,
  });
  return { status: response.status, data: await response.json() };
};

export const history = async (account, group) => {
  const { status, data } = await call(account, "GET", `/${group.id}/messages`);
  assert.equal(status, 200);
  return data;
};

export const find = async (account, group) =>
  (await call(account, "GET", "")).data.find(({ id }) => id === group.id);

export const id = (value) => new mongoose.Types.ObjectId(value);
