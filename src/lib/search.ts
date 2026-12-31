export const MAX_QUERY_LENGTH = 100; // Same limit as the server

export const toWords = (query: string) => [
  ...new Set(query.normalize("NFC").split(/\s+/).filter(Boolean)),
];

// A single letter would find nearly everything. Not so in languages where one
// character is a word, or an emoji.
export const isSearchable = (query: string) => {
  const text = query.trim();
  return text.length > 1 || /[^\u0000-\u024f]/.test(text);
};

// The same letter can be stored in several ways: é as one character, or as e with
// an accent after it. Some, such as the Hindi ड़, are always split by normalize().
const SPLIT_LETTERS = Array.from({ length: 0xffff }, (_, code) =>
  String.fromCharCode(code),
).filter(
  (letter) => /\p{L}/u.test(letter) && letter.normalize("NFC").length > 1,
);

const formsOf = (letter: string) => {
  const parts = letter.normalize("NFD");
  const forms = Array.from(
    { length: parts.length + 1 },
    (_, end) => parts.slice(0, end).normalize("NFC") + parts.slice(end),
  );
  for (const single of SPLIT_LETTERS) {
    const split = single.normalize("NFC");
    if (letter.includes(split)) forms.push(letter.replace(split, single));
  }
  return [...new Set(forms)];
};

// Matches the word in every such form. Nothing in it has a special meaning.
const toPattern = (word: string) =>
  word.replace(/\P{M}\p{M}*|\p{M}+/gu, (letter) => {
    const forms = formsOf(letter).map((form) =>
      form.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"),
    );
    return forms.length > 1 ? `(?:${forms.join("|")})` : forms[0];
  });

export interface TextPart {
  text: string;
  isMatch: boolean;
}

const LEAD = 30; // Characters before the first match

// The text from shortly before the first match, with the matches marked
export const findParts = (text: string, words: string[]): TextPart[] => {
  if (words.length === 0) return [{ text, isMatch: false }];
  const pattern = [...words]
    .sort((a, b) => b.length - a.length)
    .map(toPattern)
    .join("|");
  const matches = [...text.matchAll(new RegExp(pattern, "giu"))];

  let position = 0;
  const parts: TextPart[] = [];
  const first = matches[0]?.index ?? 0;
  if (first > LEAD * 1.5) {
    // From the start of a word, if there is one
    const space = text.slice(first - LEAD, first).search(/\s\S/);
    position = space < 0 ? first : first - LEAD + space + 1;
    parts.push({ text: "…", isMatch: false });
  }
  for (const match of matches) {
    const before = text.slice(position, match.index);
    if (before) parts.push({ text: before, isMatch: false });
    parts.push({ text: match[0], isMatch: true });
    position = match.index + match[0].length;
  }
  const rest = text.slice(position);
  if (rest) parts.push({ text: rest, isMatch: false });
  return parts;
};
