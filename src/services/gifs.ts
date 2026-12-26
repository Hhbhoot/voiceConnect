import { KLIPY_KEY } from "@/config/env";

// GIFs of KLIPY, https://docs.klipy.com. Its rules: the app itself asks for them
// and loads them (not our server), and keeps the order of the results.

const API = "https://api.klipy.com/api/v1";
const PAGE_SIZE = 24;
const TIMEOUT = 10000;

export const hasGifs = !!KLIPY_KEY;

// What is sent to the other person
export interface Gif {
  gifUrl: string;
  width: number;
  height: number;
}

export interface GifResult {
  id: string;
  title: string;
  preview: Gif;
  gif: Gif;
}

interface File {
  url: string;
  width: number;
  height: number;
  size: number;
}

const toGif = ({ url, width, height }: File): Gif => ({
  gifUrl: url,
  width,
  height,
});

const toResult = ({ id, title, file }: any): GifResult | undefined => {
  const formats = (size: string): File | undefined =>
    file?.[size]?.webp ?? file?.[size]?.gif;
  // The larger sizes look alike, but not always is the same one the lighter
  const [full] = [formats("hd"), formats("md")]
    .filter((f): f is File => !!f?.url)
    .sort((a, b) => a.size - b.size);
  const small = formats("sm") ?? full;
  if (!small?.url) return undefined; // Such as an advertisement
  return {
    id: String(id),
    title: title || "GIF",
    preview: toGif(small),
    gif: toGif(full ?? small),
  };
};

// The most popular ones if there is nothing to search for
export const findGifs = async (
  query: string,
  page: number,
  signal: AbortSignal,
): Promise<{ gifs: GifResult[]; hasMore: boolean }> => {
  const params = new URLSearchParams({
    page: String(page),
    per_page: String(PAGE_SIZE),
    content_filter: "high",
    format_filter: "webp,gif",
    ...(query && { q: query }),
  });
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort);
  const timeout = setTimeout(abort, TIMEOUT);
  try {
    const response = await fetch(
      `${API}/${KLIPY_KEY}/gifs/${query ? "search" : "trending"}?${params}`,
      { signal: controller.signal },
    );
    if (!response.ok) throw new Error(`GIF search status ${response.status}`);
    const { data } = await response.json();
    return {
      gifs: data.data.map(toResult).filter(Boolean),
      hasMore: !!data.has_next,
    };
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
  }
};
