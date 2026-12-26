// For notifications
export const shorten = (text, maxLength = 120) => {
  const characters = [...text]; // Does not cut emoji in half
  return characters.length > maxLength
    ? `${characters.slice(0, maxLength).join("")}…`
    : text;
};

const graphemes = new Intl.Segmenter();

// A single emoji, which can consist of several characters
export const isEmoji = (value) =>
  typeof value === "string" &&
  value.length <= 32 &&
  /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(value) &&
  [...graphemes.segment(value)].length === 1;
