const HOST = /^static\d*\.klipy\.com$/;

const toSize = (value) =>
  Number.isInteger(value) && value > 0 && value <= 4000 ? value : undefined;

// Details of a GIF chosen in the app, or undefined if it is not one of KLIPY's.
// Any other address could be used to find out who opens the chat, and when.
export const toGif = ({ gifUrl, width, height }) => {
  if (typeof gifUrl !== "string" || gifUrl.length > 500) return undefined;
  const url = URL.canParse(gifUrl) && new URL(gifUrl);
  if (!url || url.protocol !== "https:" || !HOST.test(url.host)) {
    return undefined;
  }
  return { url: url.href, width: toSize(width), height: toSize(height) };
};
