# Gateway HTTP API (contract)

Normative shapes for **`lendpay-backend`** consumers (`lendpay-app`, automation, etc.). Errors use JSON with at least **`error`** (string) and usually **`code`** (string).

Base path in production is typically the App Runner / reverse-proxy origin (no trailing slash).

## `GET /health`

**200** — liveness.

```json
{
  "status": "ok",
  "service": "paid-workflow-gateway"
}
```

## `GET /health/ready`

**200** — readiness metadata (always 200; inspect `checks` for configuration state).

```json
{
  "status": "ready",
  "service": "paid-workflow-gateway",
  "checks": {
    "x402PayeeConfigured": true,
    "settlementKeyConfigured": true
  }
}
```

- `x402PayeeConfigured`: `X402_RECEIVING_ADDRESS` matches `0x` + 40 hex.
- `settlementKeyConfigured`: `BASE_SETTLEMENT_PRIVATE_KEY` matches `0x` + 64 hex.

## `GET /workflows`

**200** — JSON array of workflow definitions exposed by this gateway (today a single item).

Each item includes at least: `id`, `name`, `description`, `paymentMinUsd`, `paymentMaxUsd`, `requiredFields`.

## `POST /workflows/:workflowId/execute`

**Path:** `workflowId` is accepted for routing; the gateway currently uses a single internal workflow definition.

**Headers**

- **`Content-Type: application/json`**
- **`X-PAYMENT`** or **`PAYMENT-SIGNATURE`**: x402 v2 payment payload when payment is required / supplied.
- **`Authorization`**: optional `Bearer <KeeperHub API key>` (else `DEFAULT_KEEPERHUB_API_KEY` from env for dev).

**Body (JSON)** — validated with zod; DorkFi-style `triggerData` uses integer app/ASA ids.

| Field | Type | Notes |
| ----- | ---- | ----- |
| `chain` | string | e.g. `algorand` |
| `protocol` | string | e.g. `dorkfi` |
| `action` | string | e.g. `repay` |
| `targetAddress` | string | `0x` + 40 hex |
| `benefactorAddress` | string | EVM or 58-char Algorand |
| `asset` | string | e.g. `USDC` |
| `amount` | string | USD decimal within workflow min/max |
| `triggerData` | object | `marketAppId`, `assetId`, `poolId` (positive ints); optional `underlyingAssetId` |

**Responses (selection)**

| Status | `code` (when present) | Meaning |
| ------ | -------------------- | ------- |
| 200 | — | `success`, `workflowId`, `executionId`, `status: "submitted"`, `settlement` |
| 400 | `VALIDATION_ERROR` | Body failed zod; `details.fieldErrors` |
| 400 | `AMOUNT_OUT_OF_RANGE` | `amount` outside USD bounds |
| 400 | `PAYMENT_REQUIRED` | Missing payment header; includes `x402Version`, `resource`, `accepts` |
| 402 | `PAYMENT_INVALID` | x402 verification failed |
| 503 | `MISCONFIGURED` | Missing/invalid x402 payee env |
| 503 | `SETTLEMENT_MISCONFIGURED` | Missing/invalid relayer key |
| 502 | `SETTLEMENT_FAILED` | On-chain settlement error |
| 5xx | `KEEPERHUB_*` / `INTERNAL_ERROR` | Downstream / unexpected |

---

← [Deployment index](index.md)
