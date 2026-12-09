"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Decision, DecisionScope } from "@/core/triage";
import { sendJson, useProtectedAction } from "./useProtectedAction";

/**
 * Approve / Ignore / Confirm threat for one finding.
 *  - Approve site: every result from this site (or this subdomain) is fine;
 *    it is never reported again. For Gartner, LinkedIn, customer portals.
 *  - Ignore: just this one URL is a false alarm; the rest of the site is
 *    still checked. For Medicare's "GEP" page and other unrelated hits.
 *  - Confirm threat: always Critical from now on, so it stays at the top of
 *    every email until it is taken down.
 */
export interface CurrentDecision {
  id: string;
  decision: Decision;
  scope: DecisionScope;
}

const STATE: Record<Decision, { text: string; className: string }> = {
  approved: { text: "Approved: hidden from next run", className: "bg-green-100 text-green-800" },
  ignored: { text: "Ignored: hidden from next run", className: "bg-gray-200 text-gray-700" },
  threat: { text: "Confirmed threat", className: "bg-red-600 text-white" },
};

const btn = "rounded border px-2 py-0.5 text-xs whitespace-nowrap disabled:opacity-50";

export function TriageButtons(props: {
  monitorId: string;
  hasPassword: boolean;
  fingerprint: string;
  groupKey: string | null;
  title: string;
  url: string | null;
  current?: CurrentDecision;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const { run, element, error } = useProtectedAction(props.monitorId, props.hasPassword);
  const base = `/api/monitors/${props.monitorId}/decisions`;
  const site = props.groupKey;

  async function decide(decision: Decision, scope: DecisionScope) {
    const key = scope === "group" && site ? site : props.fingerprint;
    const label = scope === "group" && site ? site : props.url ?? props.title;
    const prompt = {
      approved: { title: `Approve ${site}?`, message: `Every result from ${site} will be treated as fine and not reported again. You can undo this under "Your decisions".`, confirmLabel: "Approve site" },
      ignored: { title: "Ignore this result?", message: "This URL will not be reported again. Other pages on the same site are still checked.", confirmLabel: "Ignore" },
      threat: { title: "Confirm as a threat?", message: `${scope === "group" ? `Every result from ${site}` : "This result"} will always be reported as Critical until you undo it.`, confirmLabel: "Confirm threat", danger: true },
    }[decision];
    setBusy(true);
    await run(prompt, (password) => sendJson(base, "POST", { scope, key, label, decision, password }), () => router.refresh());
    setBusy(false);
  }

  async function undo() {
    if (!props.current) return;
    const id = props.current.id;
    setBusy(true);
    await run(
      { title: "Undo this decision?", message: "The result will be checked and reported normally again from the next run.", confirmLabel: "Undo" },
      (password) => sendJson(`${base}/${id}`, "DELETE", { password }),
      () => router.refresh(),
    );
    setBusy(false);
  }

  return (
    <div className="flex min-w-[9rem] flex-col items-start gap-1">
      {props.current ? (
        <>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATE[props.current.decision].className}`}>
            {STATE[props.current.decision].text}
          </span>
          {props.current.scope === "group" && <span className="text-xs text-gray-500">for all of {site}</span>}
          <button type="button" disabled={busy} onClick={undo} className={`${btn} border-gray-300 text-gray-700 hover:bg-gray-50`}>
            Undo
          </button>
        </>
      ) : (
        <div className="flex flex-wrap gap-1">
          {site && (
            <button
              type="button"
              disabled={busy}
              onClick={() => decide("approved", "group")}
              title={`Every result from ${site} is fine (e.g. analyst coverage, a customer portal)`}
              className={`${btn} border-green-300 text-green-800 hover:bg-green-50`}
            >
              Approve site
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => decide("ignored", "finding")}
            title="Only this URL is a false alarm (e.g. an unrelated use of the name)"
            className={`${btn} border-gray-300 text-gray-700 hover:bg-gray-50`}
          >
            Ignore
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => decide("threat", site ? "group" : "finding")}
            title="Real junk, scam or leak: always Critical until undone"
            className={`${btn} border-red-300 text-red-700 hover:bg-red-50`}
          >
            Confirm threat
          </button>
        </div>
      )}
      {error && <span className="text-xs text-red-600">{error}</span>}
      {element}
    </div>
  );
}
