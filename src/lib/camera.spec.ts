import { describe, it, expect } from "vitest";
import { describeCameraError, pickNextCamera } from "./camera";

const phone = [
  { deviceId: "f", label: "camera2 1, facing front" },
  { deviceId: "b", label: "camera2 0, facing back" },
  { deviceId: "w", label: "camera2 2, facing back" },
];

describe("pickNextCamera", () => {
  it("switches between front and back on a phone", () => {
    expect(
      pickNextCamera(phone, { deviceId: "f", facingMode: "user" }),
    ).toMatchObject({ deviceId: "b" });
    expect(
      pickNextCamera(phone, { deviceId: "b", facingMode: "environment" }),
    ).toMatchObject({ deviceId: "f" });
  });

  it("goes through the list when the side is unknown", () => {
    const laptop = [
      { deviceId: "a", label: "FaceTime HD Camera" },
      { deviceId: "b", label: "USB webcam" },
    ];
    expect(pickNextCamera(laptop, { deviceId: "a" })).toMatchObject({
      deviceId: "b",
    });
    expect(pickNextCamera(laptop, { deviceId: "b" })).toMatchObject({
      deviceId: "a",
    });
  });

  it("finds another camera when the current one is not listed", () => {
    expect(pickNextCamera(phone, {})).toMatchObject({ deviceId: "f" });
  });

  it("returns null when there is no other camera", () => {
    expect(pickNextCamera([phone[0]], { deviceId: "f" })).toBeNull();
    expect(pickNextCamera([], {})).toBeNull();
  });
});

describe("describeCameraError", () => {
  const error = (name: string) => Object.assign(new Error(), { name });

  it("explains the common causes", () => {
    expect(describeCameraError(error("NotReadableError"))).toMatch(
      /another app/,
    );
    expect(describeCameraError(error("NotAllowedError"))).toMatch(/Allow/);
    expect(describeCameraError(new Error("x"))).toBe("Please try again.");
  });
});
