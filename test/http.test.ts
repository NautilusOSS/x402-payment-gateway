import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import type { Express } from "express";

const PAY_TO = `0x${"a".repeat(40)}`;

function validExecuteBody() {
  return {
    chain: "algorand",
    protocol: "dorkfi",
    action: "repay",
    targetAddress: `0x${"b".repeat(40)}`,
    benefactorAddress: `0x${"c".repeat(40)}`,
    asset: "USDC",
    amount: "0.10",
    triggerData: {
      marketAppId: 12_345_678,
      assetId: 31_566_704,
      poolId: 12_345_679,
    },
  };
}

async function loadApp(env: Record<string, string> = {}): Promise<Express> {
  vi.resetModules();
  const merged = { LOG_LEVEL: "silent", ...env };
  for (const [key, value] of Object.entries(merged)) {
    process.env[key] = value;
  }
  const mod = await import("../src/server.js");
  return mod.app;
}

describe("HTTP gateway", () => {
  let app: Express;

  beforeEach(async () => {
    app = await loadApp({
      PORT: "3099",
      X402_RECEIVING_ADDRESS: PAY_TO,
      BASE_SETTLEMENT_PRIVATE_KEY: `0x${"1".repeat(64)}`,
    });
  });

  it("GET /health returns ok payload", async () => {
    const res = await request(app).get("/health").expect(200);
    expect(res.body).toEqual({
      status: "ok",
      service: "paid-workflow-gateway",
    });
  });

  it("GET /workflows lists the simple workflow", async () => {
    const res = await request(app).get("/workflows").expect(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({
      id: "simple-workflow",
      name: "Simple Workflow",
    });
  });

  it("POST /workflows/:id/execute returns 400 for invalid body", async () => {
    const res = await request(app)
      .post("/workflows/simple-workflow/execute")
      .send({ chain: "x" })
      .expect(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
    expect(res.body.error).toBe("Invalid request body");
    expect(res.body.details).toBeDefined();
  });

  it("POST execute returns 400 when amount is outside workflow USD bounds", async () => {
    const res = await request(app)
      .post("/workflows/simple-workflow/execute")
      .send({ ...validExecuteBody(), amount: "5.00" })
      .expect(400);
    expect(res.body.code).toBe("AMOUNT_OUT_OF_RANGE");
  });

  it("POST execute returns 503 when X402 payee address is not configured", async () => {
    const bare = await loadApp({
      PORT: "3098",
      X402_RECEIVING_ADDRESS: "",
      BASE_SETTLEMENT_PRIVATE_KEY: `0x${"2".repeat(64)}`,
    });
    const res = await request(bare)
      .post("/workflows/simple-workflow/execute")
      .send(validExecuteBody())
      .expect(503);
    expect(res.body.code).toBe("MISCONFIGURED");
  });

  it("POST execute returns 400 PAYMENT_REQUIRED with x402 accepts when payment header is missing", async () => {
    const res = await request(app)
      .post("/workflows/simple-workflow/execute")
      .set("Host", "gateway.test")
      .set("X-Forwarded-Proto", "https")
      .send(validExecuteBody())
      .expect(400);
    expect(res.body.code).toBe("PAYMENT_REQUIRED");
    expect(res.body.x402Version).toBe(2);
    expect(res.body.resource?.url).toContain("https://gateway.test/workflows/simple-workflow/execute");
    expect(Array.isArray(res.body.accepts)).toBe(true);
    expect(res.body.accepts[0]).toMatchObject({
      scheme: "exact",
      network: "eip155:8453",
      payTo: PAY_TO,
    });
  });
});
