import * as cheerio from "cheerio";

export interface PageImage {
  url: string;
  filename: string;
}

function isIntegerFilename(url: string): boolean {
  const basename = url.split("/").pop()?.split("?")[0] ?? "";
  const stem = basename.replace(/\.[^.]+$/, "");
  return /^\d+$/.test(stem);
}

function resolveUrl(src: string, origin: string): string {
  if (src.startsWith("http://") || src.startsWith("https://")) return src;
  if (src.startsWith("//")) return `https:${src}`;
  return new URL(src, origin).toString();
}

export function extractImages(html: string, pageUrl: string): PageImage[] {
  const $ = cheerio.load(html);
  const seen = new Set<string>();
  const images: PageImage[] = [];
  const srcAttrs = ["src", "data-src", "data-lazy-src", "data-original", "data-url"];

  $("img").each((_, el) => {
    for (const attr of srcAttrs) {
      const raw = $(el).attr(attr);
      if (!raw || raw.startsWith("data:")) continue;

      const resolved = resolveUrl(raw.trim(), pageUrl);
      if (!resolved.toLowerCase().endsWith(".webp")) continue;
      if (!isIntegerFilename(resolved)) continue;
      if (seen.has(resolved)) continue;

      seen.add(resolved);
      const filename = resolved.split("/").pop()?.split("?")[0] ?? `${images.length}.webp`;
      images.push({ url: resolved, filename });
      break;
    }
  });

  // Fallback: scan <script> tags for embedded image URLs
  if (images.length === 0) {
    $("script").each((_, el) => {
      const text = $(el).html() ?? "";
      const matches = text.matchAll(/"(https?:\/\/[^"]+\/\d+\.webp[^"]*)"/g);
      for (const [, rawUrl] of matches) {
        if (seen.has(rawUrl)) continue;
        seen.add(rawUrl);
        const filename = rawUrl.split("/").pop()?.split("?")[0] ?? `${images.length}.webp`;
        images.push({ url: rawUrl, filename });
      }
    });
  }

  images.sort((a, b) => {
    const numA = parseInt(a.filename.replace(/\D/g, ""), 10);
    const numB = parseInt(b.filename.replace(/\D/g, ""), 10);
    return numA - numB;
  });

  return images;
}
