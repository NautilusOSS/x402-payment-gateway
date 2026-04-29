import { config } from "../config";
import { HttpError } from "../errors";

/**
 * Resolve the KeeperHub API key for this request.
 *
 * TODO: Replace stub with real auth:
 * - Validate Bearer JWT/session with your identity provider.
 * - Map user or org to a stored KeeperHub API key (never use DEFAULT_KEEPERHUB_API_KEY in production).
 */
export async function resolveKeeperHubApiKey(
  authHeader: string | undefined
): Promise<string> {
  const trimmed = authHeader?.trim();
  const bearerMatch = trimmed ? /^Bearer\s+(.+)$/i.exec(trimmed) : null;
  const token = bearerMatch?.[1]?.trim();

  if (token) {
    return token;
  }

  if (config.defaultKeeperHubApiKey) {
    return config.defaultKeeperHubApiKey;
  }

  throw new HttpError(
    401,
    "Authorization header must be `Bearer <token>` or configure DEFAULT_KEEPERHUB_API_KEY for local dev",
    "UNAUTHORIZED"
  );
}
