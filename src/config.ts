import dotenv from "dotenv";

dotenv.config();

export const config = {
  port: parseInt(process.env.PORT ?? "3001", 10),
  keeperHubBaseUrl: process.env.KEEPERHUB_BASE_URL ?? "",
  defaultKeeperHubApiKey: process.env.DEFAULT_KEEPERHUB_API_KEY ?? "",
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
