// Saves a file from another address. Links alone cannot do that: browsers
// would open the file instead.
export const downloadFile = async (url: string, name: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Status ${response.status}`);
  const blob = await response.blob();

  const extension = blob.type.split("/")[1]?.split(";")[0] || "bin";
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = `${name}.${extension === "jpeg" ? "jpg" : extension}`;
  link.click();
  URL.revokeObjectURL(objectUrl);
};
