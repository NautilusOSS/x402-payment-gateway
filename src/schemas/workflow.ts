import { z } from "zod";

export const executeWorkflowBodySchema = z.object({
  chain: z.string().min(1, "chain is required"),
  protocol: z.string().min(1, "protocol is required"),
  action: z.string().min(1, "action is required"),
  targetAddress: z
    .string()
    .regex(/^0x[a-fA-F0-9]{40}$/, "targetAddress must be a valid 0x-prefixed address"),
  asset: z.string().min(1, "asset is required"),
  amount: z.string().min(1, "amount is required"),
});

export type ExecuteWorkflowBodyInput = z.infer<typeof executeWorkflowBodySchema>;
