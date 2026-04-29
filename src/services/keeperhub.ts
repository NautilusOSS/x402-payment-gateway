import { randomUUID } from "crypto";
import type { ExecuteWorkflowBody } from "../types/workflow";

/**
 * Stub: returns a synthetic execution id. Replace with a real `POST` to KeeperHub when ready
 * (`KEEPERHUB_BASE_URL`, bearer token, official path).
 */
export async function executeKeeperHubWorkflow(
  workflowId: string,
  body: ExecuteWorkflowBody,
  keeperHubApiKey: string
): Promise<{ executionId: string }> {
  void workflowId;
  void body;
  void keeperHubApiKey;

  return { executionId: randomUUID() };
}
