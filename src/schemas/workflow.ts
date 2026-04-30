import { z } from "zod";

export const executeWorkflowBodySchema = z.object({
  chain: z.string().min(1, "chain is required"),
  protocol: z.string().min(1, "protocol is required"),
  action: z.string().min(1, "action is required"),
  targetAddress: z
    .string()
    .regex(/^0x[a-fA-F0-9]{40}$/, "targetAddress must be a valid 0x-prefixed address"),
  asset: z.string().min(1, "asset is required"),
  /** USD decimal for gateway x402 bounds + payment; overwritten with USDC micro units on the KeeperHub call. */
  amount: z.string().min(1, "amount is required"),
  /** Ignored for KeeperHub: the gateway sets `txid` from the settlement tx after payment. */
  txid: z.string().min(1).optional(),
});

export type ExecuteWorkflowBodyInput = z.infer<typeof executeWorkflowBodySchema>;
