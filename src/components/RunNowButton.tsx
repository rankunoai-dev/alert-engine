"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Starts a manual run, then polls the run until it finishes and opens it.
 * "Send email" can be unticked for a test run that should not email the client.
 */
export function RunNowButton({ monitorId, estimatedCalls }: { monitorId: string; estimatedCalls: number }) {
  const router = useRouter();
  const [sendEmail, setSendEmail] = useState(true);
  const [state, setState] = useState<"idle" | "running" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function run() {
    setState("running");
    setMessage("Starting…");
    try {
      const res = await fetch(`/api/monitors/${monitorId}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sendEmail }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error?.message ?? `HTTP ${res.status}`);

      const runId: string = json.runId;
      router.push(`/monitors/${monitorId}?run=${runId}`);
      for (let i = 0; i < 600; i++) {
        setMessage("Running… this can take a minute.");
        await new Promise((r) => setTimeout(r, 2000));
        const poll = await fetch(`/api/runs/${runId}`).then((r) => r.json());
        const run = poll?.run;
        // Done once the run has finished and its email has been sent, failed or skipped.
        if (run?.status && run.status !== "running" && (run.emailSent || run.emailError)) break;
      }
      setState("idle");
      setMessage(null);
      router.refresh();
    } catch (err) {
      setState("error");
      setMessage(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-1.5 text-sm text-gray-600">
          <input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} disabled={state === "running"} />
          Send email
        </label>
        <button
          onClick={run}
          disabled={state === "running"}
          className="rounded-md bg-gray-900 px-3 py-1.5 text-sm text-white hover:bg-gray-700 disabled:opacity-50"
          title={`Uses up to ${estimatedCalls} API calls`}
        >
          {state === "running" ? "Running…" : "Run now"}
        </button>
      </div>
      <p className="text-xs text-gray-500">Up to {estimatedCalls} API calls per run</p>
      {message && <p className={`text-xs ${state === "error" ? "text-red-600" : "text-gray-600"}`}>{message}</p>}
    </div>
  );
}
