export interface FlareCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite: string;
}

export interface FlareSolution {
  url: string;
  status: number;
  headers: Record<string, string>;
  response: string;
  cookies: FlareCookie[];
  userAgent: string;
}

export interface FlareResponse {
  status: "ok" | "error";
  message: string;
  solution: FlareSolution;
}

const FLARESOLVERR_URL =
  process.env.FLARESOLVERR_URL ?? "http://localhost:8191/v1";

export async function solveGet(url: string): Promise<FlareResponse> {
  const res = await fetch(FLARESOLVERR_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cmd: "request.get",
      url,
      maxTimeout: 60000,
    }),
  });

  if (!res.ok) {
    throw new Error(`FlareSolverr HTTP ${res.status}: ${await res.text()}`);
  }

  return res.json() as Promise<FlareResponse>;
}
