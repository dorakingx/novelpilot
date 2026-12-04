import type { AnnaRuntime } from "../../studio/anna/runtime";
import type { BackgroundJobs, BackgroundJobState } from "../../studio/ui/context";

declare global {
  interface Window {
    __ANNA_TOOL_IDS__?: Record<string, string>;
  }
}

const HANDLE = "novel-engine";

/** Multi-chapter work runs in the bundled Executa as a host-managed async job (tools.invokeAsync). */
export function annaBackgroundJobs(anna: AnnaRuntime): BackgroundJobs | undefined {
  const toolId = typeof window !== "undefined" ? window.__ANNA_TOOL_IDS__?.[HANDLE] : undefined;
  if (!toolId || !anna.tools) return undefined;
  const tools = anna.tools;
  const map = (j: { jobId: string; state: string; result?: unknown; error?: { code?: string; message?: string } }): BackgroundJobState => ({
    jobId: j.jobId,
    state: (["queued", "running", "succeeded", "failed", "cancelled"].includes(j.state) ? j.state : "unknown") as BackgroundJobState["state"],
    result: j.result as BackgroundJobState["result"],
    error: [j.error?.code, j.error?.message].filter(Boolean).join(": ") || undefined,
  });
  return {
    async startWorkReview(projectId, runId, chapterIds) {
      const r = await tools.invokeAsync({
        tool_id: toolId,
        method: "review_work",
        args: { project_id: projectId, run_id: runId, chapter_ids: chapterIds, max_calls: chapterIds.length + 2 },
        timeoutMs: 30 * 60 * 1000,
        clientTag: `review:${projectId}:${runId}`,
      });
      return r.jobId;
    },
    async get(jobId) {
      return map(await tools.getJob({ jobId }));
    },
    async cancel(jobId) {
      await tools.cancelJob({ jobId, reason: "author stopped" });
    },
    async listActive(projectId) {
      const r = await tools.listJobs({ tool_id: toolId, limit: 20 });
      return r.jobs
        .filter((j) => (j.clientTag ?? "").startsWith(`review:${projectId}:`) && (j.state === "queued" || j.state === "running"))
        .map((j) => ({ ...map(j), runId: (j.clientTag ?? "").split(":")[2] }));
    },
  };
}
