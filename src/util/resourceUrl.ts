import type { Request } from "express";

/**
 * Public URL the browser used for this request. Behind Vite’s `/gateway` proxy the host path is
 * `http://localhost:5173/gateway/workflows/...` while Express sees `/workflows/...` on port 3001 — use
 * forwarded headers + path prefix so x402 `resource.url` matches `fetch()`.
 */
export function publicResourceUrlFromRequest(req: Request): string {
  const forwardedHost = req.get("x-forwarded-host");
  const forwardedProto =
    req.get("x-forwarded-proto") ?? req.protocol ?? "http";
  const pathPrefix = req.get("x-gateway-public-path-prefix") ?? "";
  const host = forwardedHost ?? req.get("host") ?? "localhost";
  const path = req.originalUrl.split("?")[0] ?? "";
  return `${forwardedProto}://${host}${pathPrefix}${path}`;
}
