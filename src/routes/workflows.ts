import { Router } from "express";
import { config } from "../config";
import { executeWorkflowBodySchema } from "../schemas/workflow";
import {
  recordSettlementNonce,
  validateX402Payment,
} from "../services/x402";
import { settleUsdcTransfer } from "../services/usdcSettlement";
import { resolveKeeperHubApiKey } from "../services/auth";
import { executeKeeperHubWorkflow } from "../services/keeperhub";
import type { WorkflowDefinition } from "../types/workflow";
import { publicResourceUrlFromRequest } from "../util/resourceUrl";
import { resolveGatewayPaymentAmount } from "../util/usdcAmount";

/** Base mainnet USDC — must match x402 `ExactEvmScheme` / client (`eip155:8453`). */
const BASE_MAINNET_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

/**
 * EIP-712 domain for Circle USDC `transferWithAuthorization` (EIP-3009). Required by `@x402/evm`
 * `ExactEvmScheme` in `accepts[].extra` — see `signEIP3009Authorization`.
 */
const USDC_EIP712_DOMAIN = {
  name: "USD Coin",
  version: "2",
} as const;

const MOCK_WORKFLOWS: WorkflowDefinition[] = [
  {
    id: "aave-repay",
    name: "Aave repay",
    description: "Repay debt on Aave for a given asset and amount.",
    paymentMinUsd: "0.01",
    paymentMaxUsd: "1.00",
    requiredFields: ["chain", "protocol", "action", "targetAddress", "asset", "amount"],
  },
  {
    id: "compound-repay",
    name: "Compound repay",
    description: "Repay debt on Compound for a given asset and amount.",
    paymentMinUsd: "0.01",
    paymentMaxUsd: "1.00",
    requiredFields: ["chain", "protocol", "action", "targetAddress", "asset", "amount"],
  },
  {
    id: "bridge-and-repay",
    name: "Bridge and repay",
    description: "Bridge assets then execute a repay on the destination chain.",
    paymentMinUsd: "0.50",
    paymentMaxUsd: "1.00",
    requiredFields: ["chain", "protocol", "action", "targetAddress", "asset", "amount"],
  },
];

export const workflowsRouter = Router();

workflowsRouter.get("/", (_req, res) => {
  res.json(MOCK_WORKFLOWS);
});

workflowsRouter.post("/:workflowId/execute", async (req, res, next) => {
  try {
    const workflowId = req.params.workflowId;
    const workflow = MOCK_WORKFLOWS.find((w) => w.id === workflowId);
    if (!workflow) {
      res.status(404).json({
        error: `Unknown workflow: ${workflowId}`,
        code: "WORKFLOW_NOT_FOUND",
      });
      return;
    }

    const parsed = executeWorkflowBodySchema.safeParse(req.body);
    if (!parsed.success) {
      const issues = parsed.error.flatten();
      res.status(400).json({
        error: "Invalid request body",
        code: "VALIDATION_ERROR",
        details: issues.fieldErrors,
      });
      return;
    }

    const resolvedPayment = resolveGatewayPaymentAmount(parsed.data.amount, {
      paymentMinUsd: workflow.paymentMinUsd,
      paymentMaxUsd: workflow.paymentMaxUsd,
    });
    if (!resolvedPayment.ok) {
      res.status(400).json({
        error: resolvedPayment.message,
        code: resolvedPayment.code ?? "INVALID_PAYMENT_AMOUNT",
      });
      return;
    }

    const paymentMicroUnits = resolvedPayment.microUnits;

    const paymentHeader =
      req.header("X-PAYMENT")?.trim() ||
      req.header("PAYMENT-SIGNATURE")?.trim();
    if (!paymentHeader) {
      const payTo = config.x402ReceivingAddress.trim();
      if (!payTo || !/^0x[a-fA-F0-9]{40}$/.test(payTo)) {
        res.status(503).json({
          error:
            "Gateway misconfigured: set X402_RECEIVING_ADDRESS (0x + 40 hex) for x402 payment challenges.",
          code: "MISCONFIGURED",
        });
        return;
      }

      const resourceUrl = publicResourceUrlFromRequest(req);

      res.status(400).json({
        x402Version: 2,
        error: "Missing X-PAYMENT header",
        code: "PAYMENT_REQUIRED",
        resource: { url: resourceUrl },
        accepts: [
          {
            scheme: "exact",
            network: "eip155:8453",
            amount: paymentMicroUnits,
            asset: BASE_MAINNET_USDC,
            payTo: payTo as `0x${string}`,
            maxTimeoutSeconds: 600,
            extra: {
              ...USDC_EIP712_DOMAIN,
            } as Record<string, unknown>,
          },
        ],
        extensions: null,
      });
      return;
    }

    const paymentResult = await validateX402Payment(paymentHeader, {
      expectedAmountMinUnits: paymentMicroUnits,
      bodyAmountField: parsed.data.amount,
      payTo: config.x402ReceivingAddress.trim(),
      asset: BASE_MAINNET_USDC,
      resourceUrl: publicResourceUrlFromRequest(req),
    });
    if (!paymentResult.ok) {
      res.status(402).json({
        error: paymentResult.message,
        code: "PAYMENT_INVALID",
      });
      return;
    }

    const pk = config.baseSettlementPrivateKey.trim();
    if (!/^0x[a-fA-F0-9]{64}$/.test(pk)) {
      res.status(503).json({
        error:
          "Settlement misconfigured: set BASE_SETTLEMENT_PRIVATE_KEY (0x + 64 hex relayer key with ETH on Base for gas).",
        code: "SETTLEMENT_MISCONFIGURED",
      });
      return;
    }

    let settlementTx: `0x${string}`;
    try {
      const settled = await settleUsdcTransfer({
        settlement: paymentResult.verified,
        rpcUrl: config.baseRpcUrl,
        relayerPrivateKey: pk as `0x${string}`,
      });
      settlementTx = settled.transactionHash;
      recordSettlementNonce(paymentResult.verified.nonceKey);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      res.status(502).json({
        error: `USDC settlement failed: ${msg}`,
        code: "SETTLEMENT_FAILED",
      });
      return;
    }

    const keeperHubApiKey = await resolveKeeperHubApiKey(req.header("authorization"));
    const { executionId } = await executeKeeperHubWorkflow(
      workflowId,
      parsed.data,
      keeperHubApiKey
    );

    res.status(200).json({
      success: true,
      workflowId,
      executionId,
      status: "submitted" as const,
      settlement: {
        transactionHash: settlementTx,
        network: "eip155:8453" as const,
      },
    });
  } catch (err) {
    next(err);
  }
});
