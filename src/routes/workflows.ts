import { Router } from "express";
import { config } from "../config";
import {
  executeWorkflowBodySchema,
  ogBetaSignupExecuteBodySchema,
} from "../schemas/workflow";
import {
  recordSettlementNonce,
  validateX402Payment,
} from "../services/x402";
import { settleUsdcTransfer } from "../services/usdcSettlement";
import { resolveKeeperHubApiKey } from "../services/auth";
import { executeKeeperHubWorkflow } from "../services/keeperhub";
import type {
  ExecuteWorkflowBodyInput,
  OgBetaSignupExecuteBodyInput,
} from "../schemas/workflow";
import type {
  ExecuteWorkflowBody,
  OgBetaSignupExecuteBody,
  WorkflowDefinition,
} from "../types/workflow";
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

const SIMPLE_WORKFLOW: WorkflowDefinition = {
  id: "simple-workflow",
  name: "Simple Workflow",
  description:
    "Listed slug on KeeperHub. The gateway POST body uses `triggerData` with settlement `txid`, paid `amount` (USDC micro units), timestamps, addresses, and DorkFi ids from the client `triggerData` subset.",
  paymentMinUsd: "0.01",
  paymentMaxUsd: "1.00",
  requiredFields: [
    "chain",
    "protocol",
    "action",
    "targetAddress",
    "benefactorAddress",
    "asset",
    "amount",
    "triggerData",
  ],
};

const OG_BETA_SIGNUP_WORKFLOW: WorkflowDefinition = {
  id: "og-beta-signup",
  name: "OG Beta Signup",
  description:
    "KeeperHub signup workflow. POST body: `email`, `discord`, `network`, `projectName`, `governanceToken`, and `amount` (USD for x402). Settlement merges into `triggerData`.",
  paymentMinUsd: "0.01",
  paymentMaxUsd: "1.00",
  requiredFields: [
    "email",
    "discord",
    "network",
    "projectName",
    "governanceToken",
    "amount",
  ],
};

const WORKFLOW_BY_ID: Record<string, WorkflowDefinition> = {
  [SIMPLE_WORKFLOW.id]: SIMPLE_WORKFLOW,
  [OG_BETA_SIGNUP_WORKFLOW.id]: OG_BETA_SIGNUP_WORKFLOW,
};

/** Placeholder root addresses when the KeeperHub template only reads `triggerData`. */
const PLACEHOLDER_EVM_ADDRESS =
  "0x0000000000000000000000000000000000000000" as const;

function keeperHubRefForWorkflowId(workflowId: string): string {
  switch (workflowId) {
    case "simple-workflow":
      return config.keeperHubSimpleWorkflowRef;
    case "og-beta-signup":
      return config.keeperHubOgBetaSignupWorkflowRef;
    default:
      return "";
  }
}

function buildKeeperHubExecuteBody(
  parsed: ExecuteWorkflowBodyInput,
  settlementTx: `0x${string}`,
  paymentMicroUnits: string,
): ExecuteWorkflowBody {
  const ext = parsed.triggerData;
  const now = Date.now();
  const triggeredAt = new Date(now).toISOString();
  const triggerData: ExecuteWorkflowBody["triggerData"] = {
    txid: settlementTx,
    asset: parsed.asset,
    chain: parsed.chain,
    action: parsed.action,
    amount: paymentMicroUnits,
    protocol: parsed.protocol,
    timestamp: now,
    triggered: true,
    poolId: ext.poolId,
    assetId: ext.assetId,
    marketAppId: ext.marketAppId,
    triggeredAt,
    targetAddress: parsed.targetAddress,
    benefactorAddress: parsed.benefactorAddress,
  };
  if (ext.underlyingAssetId !== undefined) {
    triggerData.underlyingAssetId = ext.underlyingAssetId;
  }
  return {
    txid: settlementTx,
    chain: parsed.chain,
    protocol: parsed.protocol,
    action: parsed.action,
    targetAddress: parsed.targetAddress,
    benefactorAddress: parsed.benefactorAddress,
    asset: parsed.asset,
    amount: paymentMicroUnits,
    triggerData,
  };
}

function buildOgBetaSignupKeeperHubBody(
  parsed: OgBetaSignupExecuteBodyInput,
  settlementTx: `0x${string}`,
  paymentMicroUnits: string,
): OgBetaSignupExecuteBody {
  const now = Date.now();
  const triggeredAt = new Date(now).toISOString();
  return {
    txid: settlementTx,
    chain: parsed.network,
    protocol: "lendpay",
    action: "og-beta-signup",
    targetAddress: PLACEHOLDER_EVM_ADDRESS,
    benefactorAddress: PLACEHOLDER_EVM_ADDRESS,
    asset: BASE_MAINNET_USDC,
    amount: paymentMicroUnits,
    triggerData: {
      txid: settlementTx,
      amount: paymentMicroUnits,
      timestamp: now,
      triggered: true,
      triggeredAt,
      email: parsed.email,
      discord: parsed.discord,
      network: parsed.network,
      projectName: parsed.projectName,
      governanceToken: parsed.governanceToken,
    },
  };
}

export const workflowsRouter = Router();

workflowsRouter.get("/", (_req, res) => {
  res.json([SIMPLE_WORKFLOW, OG_BETA_SIGNUP_WORKFLOW]);
});

workflowsRouter.post("/:workflowId/execute", async (req, res, next) => {
  try {
    const workflowId = req.params.workflowId?.trim();
    const workflow = workflowId ? WORKFLOW_BY_ID[workflowId] : undefined;
    if (!workflow) {
      res.status(404).json({
        error: `Unknown workflow: ${workflowId ?? ""}`,
        code: "WORKFLOW_NOT_FOUND",
      });
      return;
    }

    const parsedSimple = executeWorkflowBodySchema.safeParse(req.body);
    const parsedOgBeta = ogBetaSignupExecuteBodySchema.safeParse(req.body);

    const parsed =
      workflow.id === "simple-workflow"
        ? parsedSimple.success
          ? { ok: true as const, data: parsedSimple.data }
          : { ok: false as const, error: parsedSimple.error }
        : parsedOgBeta.success
          ? { ok: true as const, data: parsedOgBeta.data }
          : { ok: false as const, error: parsedOgBeta.error };

    if (!parsed.ok) {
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

    const keeperHubApiKey = resolveKeeperHubApiKey(req.header("authorization"));
    const keeperHubRef = keeperHubRefForWorkflowId(workflow.id);
    if (!keeperHubRef.trim()) {
      res.status(503).json({
        error: "Gateway misconfigured: KeeperHub workflow reference is empty.",
        code: "MISCONFIGURED",
      });
      return;
    }

    const khBody =
      workflow.id === "simple-workflow"
        ? buildKeeperHubExecuteBody(
            parsed.data as ExecuteWorkflowBodyInput,
            settlementTx,
            paymentMicroUnits,
          )
        : buildOgBetaSignupKeeperHubBody(
            parsed.data as OgBetaSignupExecuteBodyInput,
            settlementTx,
            paymentMicroUnits,
          );
    const { executionId } = await executeKeeperHubWorkflow(
      keeperHubRef,
      khBody,
      keeperHubApiKey
    );

    res.status(200).json({
      success: true,
      workflowId: workflow.id,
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
