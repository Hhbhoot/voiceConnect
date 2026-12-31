import { describe, expect, it } from "vitest";
import { findParts, isSearchable, toWords } from "./search";

const show = (text: string, query: string) =>
  findParts(text, toWords(query))
    .map((part) => (part.isMatch ? `[${part.text}]` : part.text))
    .join("");

describe("isSearchable", () => {
  it("needs two letters, or one character that is a word", () => {
    expect(["", " ", "a", " é "].map(isSearchable)).toEqual(
      Array(4).fill(false),
    );
    expect(["ab", "好", "🎉", "a b"].map(isSearchable)).toEqual(
      Array(4).fill(true),
    );
  });
});

describe("findParts", () => {
  it("marks every word in any case", () => {
    expect(show("The Train and the trains", "train the")).toBe(
      "[The] [Train] and [the] [train]s",
    );
    expect(show("ÄRGER 🎉", "ärger 🎉")).toBe("[ÄRGER] [🎉]");
  });

  it("takes special characters as they are", () => {
    expect(show("costs 5.00$ or 5x00", "5.00$")).toBe("costs [5.00$] or 5x00");
    expect(show("a\\b (c) [d]", "a\\b (c)")).toBe("[a\\b] [(c)] [d]");
  });

  it("marks a letter in every way it can be stored", () => {
    expect(show("caf\u00e9 cafe\u0301", "cafe\u0301")).toBe(
      "[caf\u00e9] [cafe\u0301]",
    );
    expect(show("ल\u095cका ल\u0921\u093cका", "ल\u095cका")).toBe(
      "[ल\u095cका] [ल\u0921\u093cका]",
    );
  });

  it("starts shortly before the first match", () => {
    const text = `${"word ".repeat(30)}castle and more`;
    expect(show(text, "castle")).toBe(
      "…word word word word word [castle] and more",
    );
    expect(show(`${"x".repeat(80)}castle`, "castle")).toBe("…[castle]");
  });

  it("shows the text without a match, such as after an edit", () => {
    expect(show("something else", "castle")).toBe("something else");
    expect(show("", "castle")).toBe("");
  });
});
