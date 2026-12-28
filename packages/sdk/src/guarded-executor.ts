import { freezeJson, snapshotJson } from "./exact-json.ts";
import type { Aurels, AuthorizeInput } from "./index.ts";

export type GuardedTool = Omit<AuthorizeInput["action"], "parameters"> & {
  perform: (parameters: Readonly<Record<string, unknown>>) => Promise<unknown>;
};

/**
 * Construct this inside the trusted runtime with its registered agent and
 * tool inventory. Authenticate the caller before invoking the returned
 * function. Keep both Aurels and provider credentials in that runtime.
 */
export function createGuardedExecutor(
  client: Aurels,
  registeredAgent: AuthorizeInput["agent"],
  tools: Readonly<Record<string, GuardedTool>>,
) {
  const agent = freezeJson(snapshotJson(registeredAgent, true));
  const inventory = new Map(Object.entries(tools).map(([name, tool]) => [name, { ...tool }]));
  return async (toolName: string, parameters: Record<string, unknown>): Promise<unknown> => {
    const tool = inventory.get(toolName);
    if (!tool) throw new Error("Tool is not registered in this Aurels executor");
    const { perform, provider, operation, category, resource } = tool;
    return client.protect(
      { agent, action: { provider, operation, category, resource, parameters } },
      (request) => perform(request.action.parameters),
      { requireExplicitAllow: true },
    );
  };
}
