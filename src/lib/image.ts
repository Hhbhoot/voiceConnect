// A square JPEG of the middle of a photo, for profile pictures. Drawing it
// again also drops the photo's hidden data, such as where it was taken.
export const toSquareJpeg = async (file: Blob, size = 512): Promise<Blob> => {
  // Turned the right way up, as phones store photos sideways
  const image = await createImageBitmap(file, {
    imageOrientation: "from-image",
  }).catch(() => {
    throw new Error("This photo could not be read. Try another one.");
  });
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(size, side);
  canvas
    .getContext("2d")!
    .drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      canvas.width,
      canvas.height,
    );
  image.close();

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("The photo could not be read")),
      "image/jpeg",
      0.9,
    ),
  );
};
