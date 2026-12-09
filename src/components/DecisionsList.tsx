"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { DecisionDTO } from "@/core/triage";
import { sendJson, useProtectedAction } from "./useProtectedAction";

const LABEL: Record<DecisionDTO["decision"], { text: string; className: string }> = {
  approved: { text: "Approved", className: "bg-green-100 text-green-800" },
  ignored: { text: "Ignored", className: "bg-gray-200 text-gray-700" },
  threat: { text: "Threat", className: "bg-red-600 text-white" },
};

/** "Your decisions" card: everything approved, ignored or confirmed, with Undo. */
export function DecisionsList(props: { monitorId: string; hasPassword: boolean; decisions: DecisionDTO[]; timezone: string }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const { run, element, error } = useProtectedAction(props.monitorId, props.hasPassword);

  if (!props.decisions.length) {
    return (
      <p className="text-sm text-gray-500">
        None yet. Use <b>Approve site</b>, <b>Ignore</b> or <b>Confirm threat</b> on a run&apos;s results; decisions apply to every later run.
      </p>
    );
  }

  async function undo(id: string) {
    setBusyId(id);
    await run(
      { title: "Undo this decision?", message: "It will be checked and reported normally again from the next run.", confirmLabel: "Undo" },
      (password) => sendJson(`/api/monitors/${props.monitorId}/decisions/${id}`, "DELETE", { password }),
      () => router.refresh(),
    );
    setBusyId(null);
  }

  return (
    <div className="space-y-2">
      <ul className="divide-y divide-gray-100 text-sm">
        {props.decisions.map((d) => (
          <li key={d.id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <span className={`mr-2 rounded-full px-2 py-0.5 text-xs font-medium ${LABEL[d.decision].className}`}>{LABEL[d.decision].text}</span>
              <span className="break-all">{d.label ?? d.key}</span>
              <span className="ml-2 text-xs text-gray-500">
                {d.scope === "group" ? "whole site" : "this URL only"} ·{" "}
                {new Date(d.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: props.timezone })}
              </span>
            </div>
            <button
              type="button"
              disabled={busyId === d.id}
              onClick={() => undo(d.id)}
              className="shrink-0 rounded border border-gray-300 px-2 py-0.5 text-xs hover:bg-gray-50 disabled:opacity-50"
            >
              Undo
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="text-xs text-red-600">{error}</p>}
      {element}
    </div>
  );
}
