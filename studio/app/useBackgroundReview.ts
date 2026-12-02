"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { newId } from "../domain/text";
import type { AiState, Id, ReviewRun } from "../domain/types";
import type { StudioRepository } from "../storage/repository";
import type { BackgroundJobs, BackgroundJobState } from "../ui/context";

interface JobDoc {
  status: string;
  done: string[];
  chapterIds: string[];
  reviews: ReviewRun[];
  calls: number;
  error?: { code: string };
}

const jobKey = (projectId: Id, runId: string) => `${projectId.startsWith("sample_") ? "s" : "p"}/${projectId}/jobs/${runId}`;

/**
 * Whole-work review as a background job. After a reload the job is found again with listActive and only
 * polled — never dispatched a second time. Completed chapters are merged as soon as the job ends.
 */
export function useBackgroundReview(repo: StudioRepository, projectId: Id, jobs: BackgroundJobs | undefined, onMerged: (s: AiState) => void) {
  const [job, setJob] = useState<(BackgroundJobState & { runId: string }) | null>(null);
  const [cancelRequested, setCancelRequested] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const merge = useCallback(
    async (runId: string) => {
      const doc = await repo.storage.get<JobDoc>(jobKey(projectId, runId));
      if (!doc) return;
      const updated = await repo.updateAi(projectId, (s) => {
        const ids = new Set(doc.value.reviews.map((r) => r.id));
        return { ...s, reviews: [...doc.value.reviews, ...s.reviews.filter((r) => !ids.has(r.id))] };
      });
      onMerged(updated.value);
    },
    [repo, projectId, onMerged]
  );

  const poll = useCallback(
    (jobId: string, runId: string) => {
      if (!jobs) return;
      const tick = async () => {
        try {
          const st = await jobs.get(jobId);
          setJob({ ...st, runId });
          if (st.state === "queued" || st.state === "running") {
            timer.current = setTimeout(tick, 3000);
          } else {
            setCancelRequested(false);
            await merge(runId); // partial results are kept even when the job failed or was cancelled
          }
        } catch {
          setJob((j) => (j ? { ...j, state: "unknown" } : j));
        }
      };
      void tick();
    },
    [jobs, merge]
  );

  useEffect(() => {
    if (!jobs) return;
    let cancelled = false;
    jobs
      .listActive(projectId)
      .then((active) => {
        const j = active[0];
        if (!cancelled && j?.runId) poll(j.jobId, j.runId);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [jobs, projectId, poll]);

  const start = useCallback(
    async (chapterIds: Id[]) => {
      if (!jobs || job?.state === "running" || job?.state === "queued") return;
      const runId = newId("run");
      const jobId = await jobs.startWorkReview(projectId, runId, chapterIds);
      setJob({ jobId, runId, state: "queued" });
      poll(jobId, runId);
    },
    [jobs, job, projectId, poll]
  );

  const cancel = useCallback(async () => {
    if (!jobs || !job) return;
    setCancelRequested(true);
    await jobs.cancel(job.jobId).catch(() => undefined);
  }, [jobs, job]);

  return { available: Boolean(jobs), job, cancelRequested, start, cancel };
}
