interface Camera {
  deviceId: string;
  label: string;
}

const BACK = /back|rear|environment/i;
const FRONT = /front|user|facetime/i;

// The camera to switch to: the other side if the names tell (phones), otherwise
// the next one in the list (several back cameras, or a laptop with a webcam).
// null when there is no other camera.
export const pickNextCamera = <T extends Camera>(
  cameras: T[],
  current: { deviceId?: string; facingMode?: string },
): T | null => {
  const others = cameras.filter((c) => c.deviceId !== current.deviceId);
  if (others.length === 0) return null;

  const wanted = current.facingMode === "environment" ? FRONT : BACK;
  const otherSide =
    current.facingMode && others.find((c) => wanted.test(c.label));
  if (otherSide) return otherSide;

  const index = cameras.findIndex((c) => c.deviceId === current.deviceId);
  return index === -1 ? others[0] : cameras[(index + 1) % cameras.length];
};

// Text for an error of the camera, to show to the user
export const describeCameraError = (error: unknown): string => {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError") {
    return "Allow access to the camera in your browser settings.";
  }
  if (name === "NotReadableError" || name === "AbortError") {
    return "The camera is in use by another app. Close it and try again.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "The other camera could not be found.";
  }
  return "Please try again.";
};
