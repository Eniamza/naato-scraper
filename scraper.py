"""
Image downloader using curl_cffi with Chrome TLS impersonation.

Usage:
    echo '{"urls": [...], "referer": "..."}' | python scraper.py

Input (JSON on stdin):
    { "urls": [{"url": "...", "filename": "0.webp"}, ...], "referer": "https://..." }

Output (JSON on stdout):
    { "count": N, "images": [{ "filename": "0.webp", "url": "...", "data": "<base64>" }, ...] }
"""

import sys
import json
import base64
import time
import random


def main():
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError as e:
        json.dump({"error": f"Invalid JSON input: {e}"}, sys.stdout)
        sys.exit(1)

    urls = payload.get("urls", [])
    # CDN hotlink check only allows the origin as referer, not the full page URL
    raw_referer = payload.get("referer", "")
    try:
        parsed = __import__("urllib.parse", fromlist=["urlparse"]).urlparse(raw_referer)
        referer = f"{parsed.scheme}://{parsed.netloc}/"
    except Exception:
        referer = raw_referer

    if not urls:
        json.dump({"error": "No URLs provided"}, sys.stdout)
        sys.exit(1)

    from curl_cffi import requests as curl_requests

    images = []

    for i, item in enumerate(urls):
        if i > 0:
            time.sleep(0.1 + random.random() * 0.25)

        url = item["url"]
        filename = item["filename"]
        print(f"[dl] {filename} ({i+1}/{len(urls)})", file=sys.stderr)

        try:
            resp = curl_requests.get(
                url,
                headers={
                    "Referer": referer,
                    "Accept": "image/webp,image/apng,image/*,*/*;q=0.8",
                    "Accept-Language": "en-US,en;q=0.9",
                    "Sec-Fetch-Dest": "image",
                    "Sec-Fetch-Mode": "no-cors",
                    "Sec-Fetch-Site": "cross-site",
                },
                impersonate="chrome",
                timeout=30,
            )
        except Exception as e:
            json.dump({"error": f"Download failed for {url}: {e}"}, sys.stdout)
            sys.exit(1)

        if resp.status_code != 200:
            json.dump({"error": f"HTTP {resp.status_code} for {url}"}, sys.stdout)
            sys.exit(1)

        images.append({
            "filename": filename,
            "url": url,
            "data": base64.b64encode(resp.content).decode("ascii"),
        })

    json.dump({"count": len(images), "images": images}, sys.stdout)


if __name__ == "__main__":
    main()
