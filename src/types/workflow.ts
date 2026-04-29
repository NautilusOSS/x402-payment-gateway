export interface WorkflowDefinition {
  id: string;
  name: string;
  description: string;
  /** Inclusive USD bounds for gateway x402 — body `amount` must parse within this range and match payment. */
  paymentMinUsd: string;
  paymentMaxUsd: string;
  requiredFields: string[];
}

export interface ExecuteWorkflowBody {
  chain: string;
  protocol: string;
  action: string;
  targetAddress: string;
  asset: string;
  amount: string;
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
