import dotenv from "dotenv";

dotenv.config();

const corsOriginRaw = (process.env.CORS_ORIGIN ?? "").trim();
const corsOriginParts = corsOriginRaw
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

/** When non-empty, only these origins get CORS. When unset/empty, any origin is allowed. */
const corsAllowedOrigins =
  corsOriginParts.length > 0 ? corsOriginParts : null;

export const config = {
  port: parseInt(process.env.PORT ?? "3001", 10),
  corsAllowedOrigins,
  /**
   * KeeperHub app origin (no trailing slash). Defaults to production; override for self-hosted.
   */
  keeperHubBaseUrl:
    (process.env.KEEPERHUB_BASE_URL ?? "").trim() ||
    "https://app.keeperhub.com",
  defaultKeeperHubApiKey: process.env.DEFAULT_KEEPERHUB_API_KEY ?? "",
  /**
   * KeeperHub workflow reference for `POST …/call`: dashboard **`id`** or **`listedSlug`** (default listed slug
   * `simple-workflow`). Internal ids are resolved to `listedSlug` via `GET /api/mcp/workflows`.
   * `KEEPERHUB_SIMPLE_WORKFLOW_ID` overrides `KEEPERHUB_SIMPLE_WORKFLOW_SLUG` when set.
   */
  keeperHubSimpleWorkflowRef:
    (process.env.KEEPERHUB_SIMPLE_WORKFLOW_ID ?? "").trim() ||
    (process.env.KEEPERHUB_SIMPLE_WORKFLOW_SLUG ?? "").trim() ||
    "simple-workflow",
  x402ReceivingAddress: process.env.X402_RECEIVING_ADDRESS ?? "",
  x402Network: process.env.X402_NETWORK ?? "base",
  /** Base mainnet HTTPS RPC for USDC settlement txs (relayer pays gas). */
  baseRpcUrl: process.env.BASE_RPC_URL ?? "https://mainnet.base.org",
  /**
   * Hex-encoded private key for the **relayer** wallet that submits `transferWithAuthorization`.
   * Needs a small ETH balance on Base for gas (USDC moves from payer → payee via EIP-3009).
   */
  baseSettlementPrivateKey: process.env.BASE_SETTLEMENT_PRIVATE_KEY ?? "",
} as const;
