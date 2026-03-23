import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { execFile } from "node:child_process";
import { join } from "node:path";
import JSZip from "jszip";
import { solveGet } from "./flaresolverr.js";
import { extractImages, type PageImage } from "./parser.js";

const PORT = parseInt(process.env.PORT ?? "3000", 10);
const PYTHON = process.env.PYTHON_BIN ?? "python";
const SCRAPER_PATH = join(import.meta.dirname, "..", "scraper.py");

const app = new Hono();

interface DlImage {
  filename: string;
  url: string;
  data: string; // base64
}

interface DlResult {
  count?: number;
  images?: DlImage[];
  error?: string;
}

/** Spawn the Python curl_cffi downloader with image URLs piped via stdin. */
function downloadViaPython(
  images: PageImage[],
  referer: string
): Promise<DlResult> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      PYTHON,
      [SCRAPER_PATH],
      { maxBuffer: 200 * 1024 * 1024, timeout: 5 * 60 * 1000 },
      (err, stdout, stderr) => {
        if (stderr) console.error("[python]", stderr);

        if (err) {
          try {
            resolve(JSON.parse(stdout));
          } catch {
            reject(new Error(err.message));
          }
          return;
        }

        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(new Error(`Invalid downloader output: ${stdout.slice(0, 500)}`));
        }
      }
    );

    // Send image list via stdin
    const payload = JSON.stringify({
      urls: images.map((img) => ({ url: img.url, filename: img.filename })),
      referer,
    });
    child.stdin?.write(payload);
    child.stdin?.end();
  });
}

/**
 * GET /manga/:mangaSlug/:chapterSlug
 *
 * Query params:
 *   format=zip   (default) — returns a .zip archive
 *   format=json  — returns { count, images: [{ filename, url, mimeType, data }] }
 */
app.get("/manga/:mangaSlug/:chapterSlug", async (c) => {
  const { mangaSlug, chapterSlug } = c.req.param();
  const format = c.req.query("format") ?? "zip";
  const pageUrl = `https://www.natomanga.com/manga/${mangaSlug}/${chapterSlug}`;

  // 1. FlareSolverr — bypass Cloudflare, get page HTML
  let solved;
  try {
    solved = await solveGet(pageUrl);
  } catch (err) {
    return c.json({ error: "FlareSolverr unreachable", detail: String(err) }, 502);
  }

  if (solved.status !== "ok") {
    return c.json({ error: "FlareSolverr failed", detail: solved.message }, 502);
  }

  // 2. Parse image URLs from HTML
  const images = extractImages(solved.solution.response, pageUrl);

  if (images.length === 0) {
    return c.json(
      { error: "No matching images found", url: pageUrl },
      404
    );
  }

  console.log(`[api] Found ${images.length} images, downloading via curl_cffi...`);

  // 3. Download images via Python curl_cffi (Chrome TLS fingerprint)
  let result: DlResult;
  try {
    result = await downloadViaPython(images, pageUrl);
  } catch (err) {
    return c.json({ error: "Image download failed", detail: String(err) }, 502);
  }

  if (result.error) {
    return c.json({ error: result.error }, 502);
  }

  const downloaded = result.images ?? [];
  if (downloaded.length === 0) {
    return c.json({ error: "No images downloaded" }, 502);
  }

  // 4. Return
  if (format === "json") {
    return c.json({
      manga: mangaSlug,
      chapter: chapterSlug,
      count: downloaded.length,
      images: downloaded.map((img) => ({
        filename: img.filename,
        url: img.url,
        mimeType: "image/webp",
        data: img.data,
      })),
    });
  }

  // Default: ZIP
  const zip = new JSZip();
  for (const img of downloaded) {
    zip.file(img.filename, Buffer.from(img.data, "base64"));
  }

  const zipBuffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "STORE",
  });

  return new Response(zipBuffer.buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${mangaSlug}_${chapterSlug}.zip"`,
      "X-Image-Count": String(downloaded.length),
    },
  });
});

app.get("/health", (c) => c.json({ status: "ok" }));

serve({ fetch: app.fetch, port: PORT }, () => {
  console.log(`naato-scraper running on http://localhost:${PORT}`);
  console.log(`FlareSolverr: ${process.env.FLARESOLVERR_URL ?? "http://localhost:8191/v1"}`);
  console.log(`Python: ${PYTHON}`);
});
