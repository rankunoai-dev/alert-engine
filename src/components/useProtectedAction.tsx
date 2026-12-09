"use client";

import { useCallback, useState } from "react";
import { PasswordDialog } from "./PasswordDialog";

/**
 * Runs a request guarded by the monitor password.
 *
 * Triage needs many clicks in a row, so after one correct password it is kept
 * in sessionStorage for this tab only (cleared when the tab closes, or as soon
 * as the server rejects it). Monitors without a password skip the dialog.
 */
export type ActionResult = { ok: true } | { ok: false; status: number; message: string };

const storageKey = (monitorId: string) => `monitor-password:${monitorId}`;

function cached(monitorId: string): string | null {
  try {
    return sessionStorage.getItem(storageKey(monitorId));
  } catch {
    return null;
  }
}

function remember(monitorId: string, password: string | null) {
  try {
    if (password) sessionStorage.setItem(storageKey(monitorId), password);
    else sessionStorage.removeItem(storageKey(monitorId));
  } catch {
    // Storage blocked: the dialog simply asks every time.
  }
}

/** JSON request helper returning an ActionResult instead of throwing. */
export async function sendJson(url: string, method: "POST" | "DELETE", body: unknown): Promise<ActionResult> {
  try {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) return { ok: true };
    const json = await res.json().catch(() => ({}));
    return { ok: false, status: res.status, message: json?.error?.message ?? `Request failed (HTTP ${res.status})` };
  } catch {
    return { ok: false, status: 0, message: "Network error: could not reach the server." };
  }
}

interface Prompt {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
}

export function useProtectedAction(monitorId: string, hasPassword: boolean) {
  const [dialog, setDialog] = useState<(Prompt & { request: (pw: string) => Promise<ActionResult>; done: () => void }) | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (prompt: Prompt, request: (password: string) => Promise<ActionResult>, onDone: () => void) => {
      setError(null);
      if (!hasPassword) {
        const r = await request("");
        if (r.ok) onDone();
        else setError(r.message);
        return;
      }
      const saved = cached(monitorId);
      if (saved) {
        const r = await request(saved);
        if (r.ok) return onDone();
        if (r.status !== 403) return setError(r.message);
        remember(monitorId, null); // password changed since: ask again
      }
      setDialog({ ...prompt, request, done: onDone });
    },
    [monitorId, hasPassword],
  );

  const element = dialog ? (
    <PasswordDialog
      title={dialog.title}
      message={dialog.message}
      confirmLabel={dialog.confirmLabel}
      danger={dialog.danger}
      onClose={() => setDialog(null)}
      onConfirm={async (password) => {
        const r = await dialog.request(password);
        if (!r.ok) return r.message;
        remember(monitorId, password);
        setDialog(null);
        dialog.done();
        return null;
      }}
    />
  ) : null;

  return { run, element, error };
}
