"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PasswordDialog } from "./PasswordDialog";
import { sendJson } from "./useProtectedAction";

/** Approves a new monitor with the admin password, so it starts running. */
export function ApproveMonitorButton({ monitorId, monitorName, compact }: { monitorId: string; monitorName: string; compact?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          compact
            ? "rounded border border-amber-400 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
            : "rounded-md bg-amber-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-500"
        }
      >
        Approve
      </button>
      {open && (
        <PasswordDialog
          title={`Approve "${monitorName}"?`}
          message="Once approved, the monitor runs on its schedule, spends search credits and emails its recipients. Check its settings first."
          confirmLabel="Approve monitor"
          fieldLabel="Admin password"
          onClose={() => setOpen(false)}
          onConfirm={async (password) => {
            const r = await sendJson(`/api/monitors/${monitorId}/approve`, "POST", { adminPassword: password });
            if (!r.ok) return r.message;
            setOpen(false);
            router.refresh();
            return null;
          }}
        />
      )}
    </>
  );
}
