"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PasswordDialog } from "./PasswordDialog";

/**
 * Starts a manual run (admin password required), then polls the run until it
 * finishes and opens it. "Send email" can be unticked for a test run that
 * should not email the client. Unapproved monitors cannot be run.
 */
export function RunNowButton({ monitorId, estimatedCalls, isApproved }: { monitorId: string; estimatedCalls: number; isApproved: boolean }) {
  const router = useRouter();
  const [sendEmail, setSendEmail] = useState(true);
  const [asking, setAsking] = useState(false);
  const [state, setState] = useState<"idle" | "running" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  /** Starts the run; returns an error for the dialog, or null once it has started. */
  async function start(adminPassword: string): Promise<string | null> {
    let res: Response;
    try {
      res = await fetch(`/api/monitors/${monitorId}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sendEmail, adminPassword }),
      });
    } catch {
      return "Network error: could not reach the server.";
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return json?.error?.message ?? `HTTP ${res.status}`;
    setAsking(false);
    void follow(json.runId as string);
    return null;
  }

  async function follow(runId: string) {
    setState("running");
    setMessage("Running… this can take a minute.");
    router.push(`/monitors/${monitorId}?run=${runId}`);
    try {
      for (let i = 0; i < 600; i++) {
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
      <button
        onClick={() => setAsking(true)}
        disabled={state === "running" || !isApproved}
        className="rounded-md bg-gray-900 px-3 py-1.5 text-sm text-white hover:bg-gray-700 disabled:opacity-50"
        title={isApproved ? `Uses up to ${estimatedCalls} API calls` : "An admin must approve this monitor first"}
      >
        {state === "running" ? "Running…" : "Run now"}
      </button>
      <p className="text-xs text-gray-500">{isApproved ? `Admin password needed · up to ${estimatedCalls} API calls` : "Waiting for admin approval"}</p>
      {message && <p className={`text-xs ${state === "error" ? "text-red-600" : "text-gray-600"}`}>{message}</p>}
      {asking && (
        <PasswordDialog
          title="Run this monitor now?"
          message={`A manual run uses up to ${estimatedCalls} search credits.`}
          confirmLabel="Run now"
          fieldLabel="Admin password"
          onClose={() => setAsking(false)}
          onConfirm={start}
          extra={
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} />
              Send the email to recipients (untick for a test run)
            </label>
          }
        />
      )}
    </div>
  );
}
