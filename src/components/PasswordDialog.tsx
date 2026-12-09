"use client";

import { useEffect, useRef, useState } from "react";
import { inputClass } from "./EngineConfigFields";

/**
 * Modal that asks for a monitor's password before a protected action.
 * `onConfirm` returns an error message to show, or null when it succeeded.
 */
export function PasswordDialog(props: {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  /** Defaults to "Monitor password". */
  fieldLabel?: string;
  /** Optional content under the password field (e.g. a "Send email" option). */
  extra?: React.ReactNode;
  onConfirm: (password: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const { onClose } = props;
  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const err = await props.onConfirm(password);
    setBusy(false);
    if (err) {
      setError(err);
      setPassword("");
      inputRef.current?.focus();
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onMouseDown={props.onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="password-dialog-title"
        onSubmit={submit}
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-sm space-y-4 rounded-lg bg-white p-5 text-left shadow-xl"
      >
        <h2 id="password-dialog-title" className="font-semibold">
          {props.title}
        </h2>
        <p className="text-sm text-gray-600">{props.message}</p>
        <div className="space-y-1">
          <label htmlFor="monitor-password" className="block text-sm font-medium">
            {props.fieldLabel ?? "Monitor password"}
          </label>
          <input
            ref={inputRef}
            id="monitor-password"
            type="password"
            autoComplete="current-password"
            className={inputClass}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
        {props.extra}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={props.onClose} className="rounded-md border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-50">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !password}
            className={`rounded-md px-3 py-1.5 text-sm text-white disabled:opacity-50 ${props.danger ? "bg-red-700 hover:bg-red-600" : "bg-gray-900 hover:bg-gray-700"}`}
          >
            {busy ? "Checking…" : props.confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
