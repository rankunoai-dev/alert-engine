"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { MonitorDTO } from "@/core/monitors/dto";
import type { EngineDescriptor } from "@/engines/registry";
import { CRON_PRESETS } from "./format";
import {
  EngineConfigFields,
  FieldGuide,
  FieldShell,
  configToDraft,
  draftToConfig,
  exampleDraft,
  inputClass,
  type ConfigDraft,
} from "./EngineConfigFields";

/** Worked example for the common fields, matching the engines' GEP examples. */
const COMMON_EXAMPLE = {
  clientName: "GEP",
  label: "Brand protection · US",
  cronExpr: "0 9 * * *",
  timezone: "Asia/Kolkata",
  recipients: "seo-team@rankuno.com\ngep-account@rankuno.com",
};

const COMMON_GUIDE = {
  clientName: `The client's company name, as you would write it in a report. It appears in every email subject, e.g. "[ALERT] GEP — 3 Polluting / Unapproved URLs Found".`,
  label: `Optional. Use it when one client has several monitors, e.g. one per country ("Brand protection · US", "Brand protection · UK") or one per brand. Leave empty if the client has one monitor.`,
  cronExpr: `How often the monitor runs on its own. Daily at 09:00 is right for most clients: new junk sites and leaked subdomains are caught within a day.

Each run costs Serper credits (shown on the monitor page), so "Every 6 hours" uses 4× the credits of daily. Use Custom only if you know cron syntax, e.g. "30 8 * * 1-5" = weekdays at 08:30.`,
  timezone: `The timezone the schedule runs in, and the one used for times in the emails. Pick the timezone of the team reading the alerts (start typing a city, e.g. "Kolkata" or "New_York").`,
  recipients: `Who gets the email after every run, one address per line. Put your own team first and the client's contact only once you are happy with the results.

Every run sends an email (alert, all-clear or failure), so a missing email always means something is wrong.`,
  password: `Protects this monitor: it is needed to edit, pause or delete it, and to approve, ignore or confirm results. Share it only with the people who manage this client. It cannot be recovered, so store it in your team's password manager.`,
};


/**
 * Create / edit form for any monitor. The common fields (client, schedule,
 * recipients) are fixed; the engine section is generated from the engine's
 * configFields. Creating sets the monitor password; saving an edit needs it.
 */
interface Props {
  engines: EngineDescriptor[];
  /** Present when editing. */
  monitor?: MonitorDTO;
  initialEngineSlug?: string;
}

export function MonitorForm({ engines, monitor, initialEngineSlug }: Props) {
  const router = useRouter();
  const editing = Boolean(monitor);

  const [engineSlug, setEngineSlug] = useState(monitor?.engineSlug ?? initialEngineSlug ?? engines[0]?.slug ?? "");
  const engine = useMemo(() => engines.find((e) => e.slug === engineSlug), [engines, engineSlug]);

  const [clientName, setClientName] = useState(monitor?.clientName ?? "");
  const [label, setLabel] = useState(monitor?.label ?? "");
  const [cronExpr, setCronExpr] = useState(monitor?.cronExpr ?? CRON_PRESETS[0].value);
  const [timezone, setTimezone] = useState(monitor?.timezone ?? "UTC");
  const [recipients, setRecipients] = useState((monitor?.recipientEmails ?? []).join("\n"));
  const [isEnabled, setIsEnabled] = useState(monitor?.isEnabled ?? true);
  const [draft, setDraft] = useState<ConfigDraft>(() =>
    engine ? configToDraft(engine.configFields, monitor?.config ?? engine.defaultConfig) : {},
  );

  // Create: `newPassword` is the password. Edit: `currentPassword` proves
  // access and `newPassword` optionally changes it.
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const mustSetPassword = !editing || !monitor?.hasPassword;

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const timezones = useMemo(() => {
    try {
      return Intl.supportedValuesOf("timeZone");
    } catch {
      return ["UTC"];
    }
  }, []);

  // New monitors default to the browser's timezone.
  useEffect(() => {
    if (!editing) setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  }, [editing]);

  /** Fills every field that has a worked example (client name, schedule, engine settings…). */
  function loadExample() {
    if (!engine) return;
    const filled = Object.values(draft).some((v) => typeof v === "string" && v.trim() !== "") || clientName;
    if (filled && !confirm(`Replace what you have typed with the ${exampleName} example? Nothing is saved until you click ${editing ? "Save changes" : "Create monitor"}.`)) return;
    if (!editing) setClientName(COMMON_EXAMPLE.clientName);
    setLabel(COMMON_EXAMPLE.label);
    setCronExpr(COMMON_EXAMPLE.cronExpr);
    setTimezone(COMMON_EXAMPLE.timezone);
    setRecipients(COMMON_EXAMPLE.recipients);
    setDraft((d) => ({ ...d, ...exampleDraft(engine.configFields) }));
    setErrors({});
  }

  function changeEngine(slug: string) {
    setEngineSlug(slug);
    const next = engines.find((e) => e.slug === slug);
    setDraft(next ? configToDraft(next.configFields, next.defaultConfig) : {});
    setErrors({});
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!engine) return;
    setErrors({});
    setFormError(null);
    if ((mustSetPassword || newPassword) && newPassword !== confirmPassword) {
      setErrors({ confirmPassword: "Passwords do not match" });
      setFormError("Please fix the highlighted fields");
      return;
    }
    setSaving(true);

    const body = {
      ...(editing ? {} : { engineSlug }),
      clientName,
      label: label || null,
      cronExpr,
      timezone,
      recipientEmails: recipients
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      isEnabled,
      config: draftToConfig(engine.configFields, draft),
      ...(editing
        ? { currentPassword: monitor?.hasPassword ? currentPassword : undefined, newPassword: newPassword || undefined }
        : { password: newPassword }),
    };

    try {
      const res = await fetch(editing ? `/api/monitors/${monitor!.id}` : "/api/monitors", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const fe: Record<string, string> = { ...(json?.error?.details?.fieldErrors ?? {}) };
        // The create API calls it `password`; the form field is newPassword.
        if (fe.password) fe.newPassword = fe.password;
        setErrors(fe);
        if (fe.currentPassword) setCurrentPassword("");
        setFormError(json?.error?.message ?? `Save failed (HTTP ${res.status})`);
        return;
      }
      router.push(`/monitors/${json.monitor.id}`);
      router.refresh();
    } catch {
      setFormError("Network error: could not reach the server.");
    } finally {
      setSaving(false);
    }
  }

  const isPreset = CRON_PRESETS.some((p) => p.value === cronExpr);
  const exampleName = engine?.configFields.find((f) => f.exampleLabel)?.exampleLabel ?? "GEP";

  return (
    <form onSubmit={submit} className="space-y-8">
      <details className="rounded-lg border border-blue-200 bg-blue-50/50 text-sm">
        <summary className="cursor-pointer select-none px-4 py-3 font-semibold text-blue-900">
          How to set up a monitor for a client · step by step, with the {exampleName} example
        </summary>
        <div className="space-y-3 border-t border-blue-100 px-4 py-3 text-gray-700">
          <ol className="list-decimal space-y-2 pl-5">
            <li>
              <b>Client</b>: the company name (e.g. <i>{exampleName}</i>) and, if it will have several monitors, a label.
            </li>
            <li>
              <b>Client brand</b>: the names people search for (<i>GEP</i>, <i>GEP SMART</i>) and two or three sentences about what the company does
              and what else shares its name. This is what separates a real threat from a harmless mention.
            </li>
            <li>
              <b>What to search</b>: usually leave the brand searches empty; the leaked-subdomain and junk searches are built for you. Add your own
              only for searches the client specifically cares about.
            </li>
            <li>
              <b>Leaked subdomains</b>: keep the automatic search on and the default risky words. Add words the client uses for internal systems
              (for GEP: <i>wopi</i>, <i>partner</i>).
            </li>
            <li>
              <b>Junk &amp; scam detection</b>: keep it on with the default searches. Turn on the AI review if an Anthropic API key is set up.
            </li>
            <li>
              <b>What is allowed</b>: the main domain, every public subdomain (ask the client or check their sitemap), sister domains and trusted
              partners. Anything listed here is never reported.
            </li>
            <li>
              <b>Schedule, recipients, password</b>: daily is usual; send to your own team first.
            </li>
            <li>
              After the first run, open the monitor page and go through the results: <b>Approve site</b> for genuine coverage, <b>Ignore</b> for
              unrelated hits, <b>Confirm threat</b> for real junk. Each decision sticks, so the next emails only show what is new and real.
            </li>
          </ol>
          <p>
            Every field below has a <b>How to fill this</b> panel with an explanation and the {exampleName} value. To see a complete, working setup,
            load the whole example and change it to your client:
          </p>
          <button type="button" onClick={loadExample} disabled={!engine} className="rounded-md border border-blue-300 bg-white px-3 py-1.5 font-medium text-blue-900 hover:bg-blue-50 disabled:opacity-50">
            Load the {exampleName} example into every field
          </button>
        </div>
      </details>

      <fieldset className="space-y-4">
        <legend className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Alert engine</legend>
        {editing || engines.length === 1 ? (
          <p className="text-sm">
            <strong>{engine?.name}</strong> <span className="text-gray-500">— {engine?.description}</span>
          </p>
        ) : (
          <FieldShell label="Engine" htmlFor="engine" error={errors.engineSlug} required>
            <select id="engine" className={inputClass} value={engineSlug} onChange={(e) => changeEngine(e.target.value)}>
              {engines.map((e) => (
                <option key={e.slug} value={e.slug}>
                  {e.name}
                </option>
              ))}
            </select>
            <p className="text-xs text-gray-500">{engine?.description}</p>
          </FieldShell>
        )}
      </fieldset>

      <fieldset className="grid gap-4 md:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Client</legend>
        <FieldShell
          label="Client name"
          htmlFor="clientName"
          error={errors.clientName}
          required
          guide={<FieldGuide guide={COMMON_GUIDE.clientName} example={COMMON_EXAMPLE.clientName} exampleLabel={exampleName} onUse={() => setClientName(COMMON_EXAMPLE.clientName)} />}
        >
          <input id="clientName" className={inputClass} value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="GEP" />
        </FieldShell>
        <FieldShell
          label="Label"
          htmlFor="label"
          error={errors.label}
          help="Optional, to tell apart several monitors for one client."
          guide={<FieldGuide guide={COMMON_GUIDE.label} example={COMMON_EXAMPLE.label} exampleLabel={exampleName} onUse={() => setLabel(COMMON_EXAMPLE.label)} />}
        >
          <input id="label" className={inputClass} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="US brand SERP" />
        </FieldShell>
      </fieldset>

      {engine && (
        <EngineConfigFields
          fields={engine.configFields}
          sectionIntros={engine.configSections}
          draft={draft}
          errors={errors}
          onChange={(k, v) => setDraft((d) => ({ ...d, [k]: v }))}
        />
      )}

      <fieldset className="grid gap-4 md:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Schedule &amp; delivery</legend>
        <FieldShell
          label="Schedule"
          htmlFor="cronPreset"
          error={errors.cronExpr}
          help="Standard 5-field cron: minute hour day-of-month month day-of-week."
          required
          guide={<FieldGuide guide={COMMON_GUIDE.cronExpr} example="Daily at 09:00 (0 9 * * *)" exampleLabel={exampleName} onUse={() => setCronExpr(COMMON_EXAMPLE.cronExpr)} />}
        >
          <select id="cronPreset" className={inputClass} value={isPreset ? cronExpr : "custom"} onChange={(e) => e.target.value !== "custom" && setCronExpr(e.target.value)}>
            {CRON_PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
            <option value="custom">Custom…</option>
          </select>
          <input aria-label="Cron expression" className={`${inputClass} mt-2 font-mono`} value={cronExpr} onChange={(e) => setCronExpr(e.target.value)} />
        </FieldShell>
        <FieldShell
          label="Timezone"
          htmlFor="timezone"
          error={errors.timezone}
          help="The schedule runs in this timezone; email timestamps use it too."
          required
          guide={<FieldGuide guide={COMMON_GUIDE.timezone} example={COMMON_EXAMPLE.timezone} exampleLabel={exampleName} onUse={() => setTimezone(COMMON_EXAMPLE.timezone)} />}
        >
          <input id="timezone" list="timezones" className={inputClass} value={timezone} onChange={(e) => setTimezone(e.target.value)} />
          <datalist id="timezones">
            {timezones.map((tz) => (
              <option key={tz} value={tz} />
            ))}
          </datalist>
        </FieldShell>
        <FieldShell
          label="Email recipients"
          htmlFor="recipients"
          error={errors.recipientEmails}
          help="One per line. Every run sends an email: an alert, an all-clear, or a failure notice."
          required
          guide={<FieldGuide guide={COMMON_GUIDE.recipients} example={COMMON_EXAMPLE.recipients} exampleLabel={exampleName} onUse={() => setRecipients(COMMON_EXAMPLE.recipients)} />}
        >
          <textarea id="recipients" rows={3} className={`${inputClass} font-mono`} value={recipients} onChange={(e) => setRecipients(e.target.value)} placeholder="seo-team@rankuno.com" />
        </FieldShell>
        <div className="space-y-1">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={isEnabled} onChange={(e) => setIsEnabled(e.target.checked)} />
            Enabled (run on schedule)
          </label>
          <p className="text-xs text-gray-500">Disabled monitors can still be run manually.</p>
        </div>
      </fieldset>

      <fieldset className="grid gap-4 md:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">Password</legend>
        <p className="text-xs text-gray-500 md:col-span-2">
          {editing && monitor?.hasPassword
            ? "Enter this monitor's password to save changes. Fill in a new password only if you want to change it."
            : editing
              ? "This monitor has no password yet. Set one: it will be needed to edit, pause or delete this monitor."
              : "Needed later to edit, pause or delete this monitor. It cannot be recovered, so keep it somewhere safe."}
        </p>
        <div className="md:col-span-2">
          <FieldGuide guide={COMMON_GUIDE.password} />
        </div>
        {editing && monitor?.hasPassword && (
          <div className="md:col-span-2 md:max-w-[calc(50%-0.5rem)]">
            <FieldShell label="Current password" htmlFor="currentPassword" error={errors.currentPassword} required>
              <input
                id="currentPassword"
                type="password"
                autoComplete="current-password"
                className={inputClass}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </FieldShell>
          </div>
        )}
        <FieldShell
          label={editing && monitor?.hasPassword ? "New password (optional)" : "Password"}
          htmlFor="newPassword"
          error={errors.newPassword}
          help="At least 8 characters."
          required={mustSetPassword}
        >
          <input
            id="newPassword"
            type="password"
            autoComplete="new-password"
            className={inputClass}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
        </FieldShell>
        <FieldShell label="Confirm password" htmlFor="confirmPassword" error={errors.confirmPassword} required={mustSetPassword}>
          <input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            className={inputClass}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </FieldShell>
      </fieldset>

      {formError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}

      <div className="flex gap-3">
        <button type="submit" disabled={saving || !engine} className="rounded-md bg-gray-900 px-4 py-2 text-sm text-white hover:bg-gray-700 disabled:opacity-50">
          {saving ? "Saving…" : editing ? "Save changes" : "Create monitor"}
        </button>
        <button type="button" onClick={() => router.back()} className="rounded-md border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50">
          Cancel
        </button>
      </div>
    </form>
  );
}
