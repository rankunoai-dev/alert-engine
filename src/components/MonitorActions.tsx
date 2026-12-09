"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PasswordDialog } from "./PasswordDialog";

/**
 * Edit / pause / delete for one monitor. Pause and delete ask for the monitor
 * password; Edit asks for it on the edit form. Used on the monitor page and,
 * with `compact`, in each dashboard row.
 */
interface Props {
  monitorId: string;
  monitorName: string;
  isEnabled: boolean;
  hasPassword: boolean;
  compact?: boolean;
}

type Pending = "toggle" | "delete" | null;

async function send(url: string, method: "PATCH" | "DELETE", body: unknown): Promise<string | null> {
  try {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) return null;
    const json = await res.json().catch(() => ({}));
    return json?.error?.message ?? `Request failed (HTTP ${res.status})`;
  } catch {
    return "Network error: could not reach the server.";
  }
}

export function MonitorActions({ monitorId, monitorName, isEnabled, hasPassword, compact }: Props) {
  const router = useRouter();
  const [pending, setPending] = useState<Pending>(null);
  const url = `/api/monitors/${monitorId}`;

  async function toggle(password: string) {
    const err = await send(url, "PATCH", { isEnabled: !isEnabled, currentPassword: password });
    if (!err) {
      setPending(null);
      router.refresh();
    }
    return err;
  }

  async function remove(password: string) {
    const err = await send(url, "DELETE", { password });
    if (!err) {
      setPending(null);
      if (!compact) router.push("/");
      router.refresh();
    }
    return err;
  }

  // Monitors created before passwords existed: Edit sets the password first.
  async function removeLegacy() {
    if (!confirm(`Delete "${monitorName}" and all of its run history? This cannot be undone.`)) return;
    const err = await remove("");
    if (err) alert(err);
  }

  const btn = compact
    ? "rounded border border-gray-300 px-2 py-0.5 text-xs hover:bg-gray-50"
    : "rounded-md border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={`/monitors/${monitorId}/edit`} className={btn}>
        {hasPassword ? "Edit" : "Edit & set password"}
      </Link>
      {hasPassword && (
        <button type="button" onClick={() => setPending("toggle")} className={btn}>
          {isEnabled ? (compact ? "Pause" : "Pause schedule") : compact ? "Enable" : "Enable schedule"}
        </button>
      )}
      <button type="button" onClick={() => (hasPassword ? setPending("delete") : removeLegacy())} className={`${btn} text-red-700`}>
        Delete
      </button>

      {pending === "toggle" && (
        <PasswordDialog
          title={`${isEnabled ? "Pause" : "Enable"} "${monitorName}"`}
          message={isEnabled ? "Scheduled runs and their emails will stop until you enable it again." : "The monitor will run and email on its schedule."}
          confirmLabel={isEnabled ? "Pause" : "Enable"}
          onConfirm={toggle}
          onClose={() => setPending(null)}
        />
      )}
      {pending === "delete" && (
        <PasswordDialog
          title={`Delete "${monitorName}"`}
          message="This deletes the monitor and all of its run history. It cannot be undone."
          confirmLabel="Delete monitor"
          danger
          onConfirm={remove}
          onClose={() => setPending(null)}
        />
      )}
    </div>
  );
}
