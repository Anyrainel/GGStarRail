import { z } from "zod";
import { sameJob } from "../../../../contracts/scannerJob";
import type { ManagerInstructionEnvelope } from "./instructions";
import { serializeManagerInstructionEnvelope } from "./instructions";

const TextSchema = z.object({ zh: z.string(), en: z.string() });
const StepSchema = TextSchema.extend({
  key: z.string(),
  completed: z.number().int().nonnegative(),
  total: z.number().int().nonnegative().nullable(),
  showCount: z.boolean().default(true),
  state: z.enum(["pending", "running", "complete", "interrupted"]),
});
const StatusSchema = z.object({
  game: z.literal("star-rail"),
  jobId: z.string().nullable(),
  kind: z.enum(["manage", "scan"]).nullable(),
  phase: z.enum(["idle", "pending", "running", "completed", "failed"]),
  count: z.number().int().nonnegative(),
  progress: z.object({
    message: TextSchema.nullable(),
    steps: z.array(StepSchema),
  }),
});
const ResultSchema = z.object({
  jobId: z.string(),
  kind: z.literal("manage"),
  verified: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  needsReview: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  instructions: z.array(z.object({ classification: z.string() })),
  entries: z.array(
    z.object({
      instructionId: z.string(),
      status: z.enum(["pending", "mutationStarted", "verified", "needsReview"]),
      change: z.object({
        field: z.enum(["lock", "discard"]),
        before: z.boolean(),
        desired: z.boolean(),
      }),
    })
  ),
});
const FailureSchema = z.object({
  jobId: z.string().optional(),
  error: TextSchema.extend({ details: z.string() }),
});
export type ScannerStatus = z.infer<typeof StatusSchema>;
export type ScannerResult = z.infer<typeof ResultSchema>;

export class ScannerManagerError extends Error {
  constructor(
    public readonly code:
      | "connect"
      | "busy"
      | "wrong-game"
      | "request"
      | "response"
      | "operation",
    public readonly feedback?: { zh: string; en: string; details: string }
  ) {
    super(code);
  }
}

const ContinuousSnapshotSchema = z.object({
  sessionId: z.string().min(1).max(128),
  revision: z.number().int().nonnegative().safe(),
  updatedAt: z.number().int().nonnegative().safe(),
  data: z
    .object({ source: z.literal("HSR-Scanner"), version: z.literal(4) })
    .passthrough(),
});
export type ContinuousSnapshot = z.infer<typeof ContinuousSnapshotSchema>;
export class ContinuousCaptureError extends Error {
  constructor(
    public readonly code:
      | "connect"
      | "unsupported"
      | "disabled"
      | "waiting"
      | "failed"
      | "response",
    public readonly details?: string
  ) {
    super(code);
  }
}

export class ScannerManagerClient {
  private readonly base: string;
  constructor(port: number) {
    if (!Number.isInteger(port) || port < 1024 || port > 65535)
      throw new ScannerManagerError("connect");
    this.base = `http://127.0.0.1:${port}`;
  }

  private async request(
    path: string,
    signal?: AbortSignal,
    body?: string,
    expectedJobId?: string
  ): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(`${this.base}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers:
          body === undefined
            ? undefined
            : { "Content-Type": "application/json" },
        body,
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(5000)])
          : AbortSignal.timeout(5000),
        redirect: "error",
        cache: "no-store",
        credentials: "omit",
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new ScannerManagerError("connect");
    }
    if (!response.ok) {
      const failure = FailureSchema.safeParse(
        await response.json().catch(() => null)
      );
      throw new ScannerManagerError(
        response.status === 409 ? "busy" : "request",
        failure.success &&
          (!expectedJobId || sameJob(expectedJobId, failure.data.jobId))
          ? failure.data.error
          : undefined
      );
    }
    try {
      return await response.json();
    } catch {
      throw new ScannerManagerError("response");
    }
  }

  async continuous(signal?: AbortSignal): Promise<ContinuousSnapshot> {
    let response: Response;
    try {
      response = await fetch(`${this.base}/continuous`, {
        method: "GET",
        signal,
        cache: "no-store",
        credentials: "omit",
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new ContinuousCaptureError("connect");
    }
    if (response.status === 404 || response.status === 405)
      throw new ContinuousCaptureError("unsupported");
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const failure = z
        .object({ error: z.string(), details: z.string().optional() })
        .safeParse(body);
      if (failure.success) {
        const code = failure.data.error;
        if (response.status === 409 && code === "continuous_capture_disabled")
          throw new ContinuousCaptureError("disabled");
        if (response.status === 503 && code === "continuous_capture_no_data")
          throw new ContinuousCaptureError("waiting");
        if (response.status === 503 && code === "continuous_capture_failed")
          throw new ContinuousCaptureError("failed", failure.data.details);
      }
      throw new ContinuousCaptureError("response");
    }
    const parsed = ContinuousSnapshotSchema.safeParse(body);
    if (!parsed.success) throw new ContinuousCaptureError("response");
    return parsed.data;
  }

  async status(signal?: AbortSignal): Promise<ScannerStatus> {
    const body = await this.request("/status", signal);
    if (
      typeof body === "object" &&
      body !== null &&
      "game" in body &&
      body.game !== "star-rail"
    )
      throw new ScannerManagerError("wrong-game");
    const parsed = StatusSchema.safeParse(body);
    if (!parsed.success) throw new ScannerManagerError("response");
    return parsed.data;
  }

  async apply(
    envelope: ManagerInstructionEnvelope,
    signal?: AbortSignal
  ): Promise<string> {
    // Verify the game before sending any instruction; POST is never retried automatically.
    await this.status(signal);
    const body = await this.request(
      "/manage",
      signal,
      serializeManagerInstructionEnvelope(envelope)
    );
    const parsed = z
      .object({ game: z.literal("star-rail"), jobId: z.string() })
      .safeParse(body);
    if (!parsed.success) throw new ScannerManagerError("response");
    return parsed.data.jobId;
  }

  async result(jobId: string, signal?: AbortSignal): Promise<ScannerResult> {
    const body = await this.request(
      `/result?jobId=${encodeURIComponent(jobId)}`,
      signal,
      undefined,
      jobId
    );
    const failure = FailureSchema.safeParse(body);
    if (failure.success) {
      if (!sameJob(jobId, failure.data.jobId))
        throw new ScannerManagerError("response");
      throw new ScannerManagerError("operation", failure.data.error);
    }
    const parsed = ResultSchema.safeParse(body);
    if (!parsed.success || !sameJob(jobId, parsed.data.jobId))
      throw new ScannerManagerError("response");
    return parsed.data;
  }

  async stop(jobId: string): Promise<void> {
    await this.request(
      `/cancel?jobId=${encodeURIComponent(jobId)}`,
      undefined,
      "{}"
    );
  }
}
