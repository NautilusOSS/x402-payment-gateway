export interface WorkflowDefinition {
  id: string;
  /** Listed slug on KeeperHub if different from `id` (defaults to `id` when calling the API). */
  keeperHubSlug?: string;
  name: string;
  description: string;
  /** Inclusive USD bounds for gateway x402 — body `amount` must parse within this range and match payment. */
  paymentMinUsd: string;
  paymentMaxUsd: string;
  requiredFields: string[];
}

/**
 * JSON body for `POST …/api/mcp/workflows/…/call`.
 * The gateway sets **`amount`** to the settled payment in **USDC minimum units** (integer string, e.g. `"10000"` for $0.01)
 * and **`txid`** to the Base **`transferWithAuthorization`** tx hash.
 */
export interface ExecuteWorkflowBody {
  chain: string;
  protocol: string;
  action: string;
  targetAddress: string;
  benefactorAddress: string;
  asset: string;
  amount: string;
  /** Base USDC settlement transaction hash (`0x` + 64 hex). */
  txid: string;
}

export interface ExecuteWorkflowResponse {
  success: true;
  workflowId: string;
  executionId: string;
  status: "submitted";
  settlement?: {
    transactionHash: string;
    network: "eip155:8453";
  };
}
