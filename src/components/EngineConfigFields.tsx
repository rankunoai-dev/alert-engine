"use client";

import type { ConfigField } from "@/engines/types";

/**
 * Renders any engine's settings from its `configFields` declaration. Values are
 * kept as form drafts (lists as newline text, numbers as strings) and turned
 * into real config values by draftToConfig() on submit.
 */
export type ConfigDraft = Record<string, string | boolean>;

function toDraftValue(f: ConfigField, v: unknown): string | boolean {
  if (f.type === "boolean") return Boolean(v);
  if (f.type === "list") return Array.isArray(v) ? v.join("\n") : "";
  return v === undefined || v === null ? "" : String(v);
}

export function configToDraft(fields: ConfigField[], config: Record<string, unknown>): ConfigDraft {
  const draft: ConfigDraft = {};
  for (const f of fields) draft[f.key] = toDraftValue(f, config[f.key]);
  return draft;
}

/** Every field's worked example (e.g. GEP's), as form values. Fields without one are left out. */
export function exampleDraft(fields: ConfigField[]): ConfigDraft {
  const draft: ConfigDraft = {};
  for (const f of fields) if (f.example !== undefined) draft[f.key] = toDraftValue(f, f.example);
  return draft;
}

/** Shows an example value the way it would look in the form. */
function exampleText(f: ConfigField): string {
  const v = toDraftValue(f, f.example);
  if (typeof v === "boolean") return v ? "Ticked" : "Not ticked";
  if (f.type === "select") return f.options.find((o) => o.value === v)?.label ?? v;
  return v || "(left empty)";
}

export function draftToConfig(fields: ConfigField[], draft: ConfigDraft): Record<string, unknown> {
  const config: Record<string, unknown> = {};
  for (const f of fields) {
    const v = draft[f.key];
    if (f.type === "boolean") config[f.key] = Boolean(v);
    else if (f.type === "list")
      config[f.key] = String(v ?? "")
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
    else if (f.type === "number") config[f.key] = v === "" ? undefined : Number(v);
    else config[f.key] = String(v ?? "");
  }
  return config;
}

export const inputClass =
  "w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-gray-900 focus:outline-none focus:ring-1 focus:ring-gray-900";

/**
 * Collapsible "How to fill this" panel: the guide's paragraphs, a worked
 * example and a button that copies the example into the field.
 */
export function FieldGuide(props: { guide?: string; example?: string; exampleLabel?: string; onUse?: () => void }) {
  if (!props.guide && !props.example) return null;
  const who = props.exampleLabel ?? "an";
  return (
    <details className="group rounded-md border border-blue-100 bg-blue-50/40 text-xs">
      <summary className="cursor-pointer select-none px-2.5 py-1.5 font-medium text-blue-800">
        How to fill this{props.example ? ` · ${who} example` : ""}
      </summary>
      <div className="space-y-2 border-t border-blue-100 px-2.5 py-2 text-gray-700">
        {props.guide?.split(/\n\s*\n/).map((para, i) => (
          <p key={i} className="whitespace-pre-line leading-relaxed">
            {para.trim()}
          </p>
        ))}
        {props.example && (
          <div>
            <p className="font-semibold text-gray-600">Example for {who}:</p>
            <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded border border-gray-200 bg-white px-2 py-1.5 font-mono text-[11px] text-gray-800">
              {props.example}
            </pre>
            {props.onUse && (
              <button type="button" onClick={props.onUse} className="mt-1.5 rounded border border-blue-300 bg-white px-2 py-0.5 text-blue-800 hover:bg-blue-50">
                Use this example
              </button>
            )}
          </div>
        )}
      </div>
    </details>
  );
}

export function FieldShell(props: {
  label: string;
  htmlFor: string;
  help?: string;
  error?: string;
  required?: boolean;
  guide?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={props.htmlFor} className="block text-sm font-medium">
        {props.label}
        {props.required && <span className="text-red-600"> *</span>}
      </label>
      {props.children}
      {props.help && <p className="text-xs text-gray-500">{props.help}</p>}
      {props.error && <p className="text-xs text-red-600">{props.error}</p>}
      {props.guide}
    </div>
  );
}

export function EngineConfigFields(props: {
  fields: ConfigField[];
  draft: ConfigDraft;
  errors: Record<string, string>;
  onChange: (key: string, value: string | boolean) => void;
  /** Optional one-line explanation under each section heading. */
  sectionIntros?: Record<string, string>;
}) {
  const sections = [...new Set(props.fields.map((f) => f.section ?? "Settings"))];

  return (
    <>
      {sections.map((section) => (
        <fieldset key={section} className="space-y-4">
          <legend className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-500">{section}</legend>
          {props.sectionIntros?.[section] && <p className="-mt-1 text-xs text-gray-500">{props.sectionIntros[section]}</p>}
          {props.fields
            .filter((f) => (f.section ?? "Settings") === section)
            .map((f) => {
              const id = `config-${f.key}`;
              const error = props.errors[`config.${f.key}`];
              const value = props.draft[f.key];
              const guide = (
                <FieldGuide
                  guide={f.guide}
                  example={f.example !== undefined ? exampleText(f) : undefined}
                  exampleLabel={f.exampleLabel}
                  onUse={f.example !== undefined ? () => props.onChange(f.key, toDraftValue(f, f.example)) : undefined}
                />
              );

              if (f.type === "boolean") {
                return (
                  <div key={f.key} className="space-y-1">
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <input id={id} type="checkbox" checked={Boolean(value)} onChange={(e) => props.onChange(f.key, e.target.checked)} />
                      {f.label}
                    </label>
                    {f.help && <p className="text-xs text-gray-500">{f.help}</p>}
                    {error && <p className="text-xs text-red-600">{error}</p>}
                    {guide}
                  </div>
                );
              }

              return (
                <FieldShell key={f.key} label={f.label} htmlFor={id} help={f.help} error={error} required={f.required} guide={guide}>
                  {f.type === "textarea" ? (
                    <textarea
                      id={id}
                      rows={4}
                      className={inputClass}
                      placeholder={f.placeholder}
                      value={String(value ?? "")}
                      onChange={(e) => props.onChange(f.key, e.target.value)}
                    />
                  ) : f.type === "list" ? (
                    <textarea
                      id={id}
                      rows={4}
                      className={`${inputClass} font-mono`}
                      placeholder={f.placeholder}
                      value={String(value ?? "")}
                      onChange={(e) => props.onChange(f.key, e.target.value)}
                    />
                  ) : f.type === "select" ? (
                    <select id={id} className={inputClass} value={String(value ?? "")} onChange={(e) => props.onChange(f.key, e.target.value)}>
                      {f.options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id={id}
                      type={f.type === "number" ? "number" : "text"}
                      min={f.type === "number" ? f.min : undefined}
                      max={f.type === "number" ? f.max : undefined}
                      placeholder={f.type === "text" ? f.placeholder : undefined}
                      className={inputClass}
                      value={String(value ?? "")}
                      onChange={(e) => props.onChange(f.key, e.target.value)}
                    />
                  )}
                </FieldShell>
              );
            })}
        </fieldset>
      ))}
    </>
  );
}
