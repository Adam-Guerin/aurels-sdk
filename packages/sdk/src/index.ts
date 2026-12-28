import { freezeJson, snapshotJson } from "./exact-json.ts";
export { createGuardedExecutor } from "./guarded-executor.ts";
export type { GuardedTool } from "./guarded-executor.ts";
export type AurelsDecision = "ALLOW" | "BLOCK" | "REQUIRE_APPROVAL";
export interface AuthorizeInput { request_id?: string; agent: { id: string; name?: string; type?: string; owner?: string; environment?: "development" | "staging" | "production"; trust_level?: number }; actor?: { user_id?: string; organization_id?: string }; action: { provider: string; operation: string; category: string; resource?: string; parameters: Record<string, unknown> }; context?: { session_id?: string; workflow_id?: string; metadata?: Record<string, unknown> }; }
export interface ExecutionPermit { version: "1"; permit_id: string; tenant_id: string; agent_id: string; action_hash: string; decision_id: string; request_id: string; audience?: string; resource?: string; policy_version: string; issued_at: string; expires_at: string; nonce: string; signature: string; }
export interface AuthorizationDecision { decision: AurelsDecision; risk_score: number; risk_factors: string[]; reasons: string[]; matched_policies: Array<{ id: string; name: string; version: number; decision: AurelsDecision }>; approval_id?: string; authorization_token?: string; execution_permit?: ExecutionPermit; audit_id: string; }
export interface WrapOptions { agent: AuthorizeInput["agent"]; context?: AuthorizeInput["context"]; toAuthorization?: (path: string[], args: unknown[]) => Omit<AuthorizeInput, "agent" | "context">; }
export class Aurels {
  private readonly requestTimeoutMs: number;

  constructor(private readonly options: { apiKey: string; baseUrl?: string; fetch?: typeof fetch; requestTimeoutMs?: number }) {
    if (!options.apiKey) throw new Error("Aurels requires an API key");
    this.requestTimeoutMs = options.requestTimeoutMs ?? 10_000;
    if (!Number.isInteger(this.requestTimeoutMs) || this.requestTimeoutMs < 1 || this.requestTimeoutMs > 60_000) {
      throw new Error("Aurels request timeout must be between 1 and 60000 ms");
    }
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error("Aurels request timed out");
        reject(error);
        controller.abort(error);
      }, this.requestTimeoutMs);
    });
    try {
      const exchange = async () => {
        const response = await (this.options.fetch ?? fetch)(`${(this.options.baseUrl ?? "http://localhost:3000").replace(/\/$/, "")}${path}`, {
          ...init,
          redirect: "error",
          signal: controller.signal,
          headers: { "content-type": "application/json", "x-api-key": this.options.apiKey, ...(init?.headers ?? {}) },
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body?.error?.message ?? `Aurels request failed (${response.status})`);
        return body as T;
      };
      return await Promise.race([exchange(), deadline]);
    } finally {
      clearTimeout(timer);
    }
  }
  authorize(input: AuthorizeInput) { return this.request<AuthorizationDecision>("/api/v1/authorize", { method: "POST", body: JSON.stringify(input) }); }
  verifyPermit(permit: ExecutionPermit, request: AuthorizeInput) { return this.request<{ valid: boolean }>("/api/v1/permits/verify", { method: "POST", body: JSON.stringify({ permit, request }) }); }
  getApproval(id: string) { return this.request<{ approval: { id: string; status: "PENDING" | "APPROVED" | "DENIED"; resolved_at?: string; resolved_by?: string; execution_permit?: ExecutionPermit } }>(`/api/v1/approvals/${encodeURIComponent(id)}`).then((result) => result.approval); }
  async waitForApproval(id: string, options: { pollIntervalMs?: number; timeoutMs?: number } = {}) { const started = Date.now(); const timeout = options.timeoutMs ?? 300_000; while (Date.now() - started < timeout) { const approval = await this.getApproval(id); if (!approval) throw new Error("Approval not found"); if (approval.status === "APPROVED") return approval; if (approval.status === "DENIED") throw new Error("Approval denied"); await new Promise((resolve) => setTimeout(resolve, options.pollIntervalMs ?? 1_000)); } throw new Error("Approval timed out; protected action remains denied"); }
  /** Execute using the supplied immutable request; arbitrary closure state is outside this boundary. */
  async protect<T>(
    input: AuthorizeInput,
    perform: (request: Readonly<AuthorizeInput>) => Promise<T>,
    options?: { requireExplicitAllow?: boolean },
  ): Promise<T> {
    const parameters = snapshotJson(input.action.parameters);
    const request = freezeJson(snapshotJson({ ...input, request_id: input.request_id ?? crypto.randomUUID(), action: { ...input.action, parameters } }, true));
    const result = await this.authorize(request);
    if (result.decision === "BLOCK") throw new Error(`Blocked by Aurels: ${result.reasons?.[0] ?? "policy"}`);
    if (result.decision !== "ALLOW" && result.decision !== "REQUIRE_APPROVAL") throw new Error("Aurels returned an invalid authorization decision");
    if (options?.requireExplicitAllow && !result.matched_policies?.some((policy) => policy.decision === "ALLOW")) {
      throw new Error("Aurels guarded execution requires an explicit allow policy");
    }
    const approved = result.decision === "REQUIRE_APPROVAL" && result.approval_id ? await this.waitForApproval(result.approval_id) : undefined;
    const permit = result.decision === "ALLOW" ? result.execution_permit : approved?.execution_permit;
    if (!permit) throw new Error("Aurels did not issue an execution permit; action remains denied");
    const verified = await this.verifyPermit(permit, request);
    if (verified.valid !== true) throw new Error("Aurels execution permit verification failed");
    return perform(request);
  }
  /** Wrap an object such as Octokit. Calls are only invoked after an action-bound, one-time permit is verified. */
  wrap<T extends object>(target: T, options: WrapOptions): T { const visit = (value: object, path: string[]): object => new Proxy(value, { get: (source, property, receiver) => { const next = Reflect.get(source, property, receiver); if (typeof property !== "string") return next; if (typeof next === "function") return async (...args: unknown[]) => { const boundArgs = freezeJson(snapshotJson(args)); const derived = options.toAuthorization?.([...path, property], boundArgs) ?? githubAuthorization([...path, property], boundArgs); return this.protect({ ...derived, agent: options.agent, context: { ...options.context, metadata: { ...options.context?.metadata, permit_audience: "aurels-github-gateway" } } }, () => next.apply(source, boundArgs)); }; return next && typeof next === "object" ? visit(next, [...path, property]) : next; } }); return visit(target, []) as T; }
}

function githubAuthorization(path: string[], args: unknown[]): Omit<AuthorizeInput, "agent" | "context"> {
  const name = path.join("."); const first = (args[0] ?? {}) as Record<string, unknown>; const params = { ...first };
  if (/repos\.delete$/i.test(name)) return { action: { provider: "github", operation: "repository.delete", category: "infrastructure", resource: String(first.repo ?? "repository"), parameters: params } };
  if (/repos\.(update|setVisibility)$/i.test(name)) {
    const visibility = first.private === false ? "public" : first.visibility;
    return { action: { provider: "github", operation: "repository.visibility.update", category: "infrastructure", resource: String(first.repo ?? "repository"), parameters: { ...params, ...(visibility === undefined ? {} : { visibility }) } } };
  }
  if (/pulls\.merge$/i.test(name)) return { action: { provider: "github", operation: "pull_request.merge", category: "infrastructure", resource: String(first.repo ?? "pull-request"), parameters: params } };
  if (/git\.createRef|repos\.createBranch/i.test(name)) return { action: { provider: "github", operation: "branch.create", category: "infrastructure", resource: String(first.repo ?? "repository"), parameters: params } };
  return { action: { provider: "github", operation: name, category: "infrastructure", parameters: params } };
}
