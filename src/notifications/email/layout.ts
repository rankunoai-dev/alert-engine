/**
 * Shared email HTML building blocks.
 *
 * Email clients are not browsers: Outlook desktop renders with Word, Gmail
 * strips <style> blocks, and phones shrink everything. So: tables for layout,
 * inline styles only, web-safe fonts, no images. Every dynamic value must pass
 * through escapeHtml(); functions taking `html` expect already-safe markup.
 */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const COLORS = {
  alert: "#b42318",
  alertSoft: "#fef3f2",
  warning: "#b54708",
  warningSoft: "#fffaeb",
  high: "#c4320a",
  highSoft: "#fff4ed",
  ok: "#067647",
  okSoft: "#ecfdf3",
  failed: "#475467",
  failedSoft: "#f2f4f7",
  info: "#175cd3",
  border: "#eaecf0",
  muted: "#667085",
  text: "#101828",
  link: "#175cd3",
  page: "#f2f4f7",
  zebra: "#f9fafb",
};

const FONT = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** e.g. "8 Dec 2026, 16:30 GMT+5:30". Falls back to UTC for an unknown timezone. */
export function formatDateTime(date: Date, timeZone: string): string {
  const opts: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  };
  try {
    return new Intl.DateTimeFormat("en-GB", { ...opts, timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: "UTC" }).format(date);
  }
}

/** Short, readable form of a URL for link text: host + path, without "https://www.", capped in length. */
export function displayUrl(url: string, max = 70): string {
  let text = url;
  try {
    const u = new URL(url);
    text = u.hostname.replace(/^www\./, "") + (u.pathname === "/" ? "" : u.pathname) + u.search;
  } catch {
    // not a URL: show as-is
  }
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Pill label. `soft` = tinted background with coloured text. */
export function badge(label: string, color: string, soft?: string): string {
  const style = soft
    ? `background:${soft};color:${color};border:1px solid ${color}33`
    : `background:${color};color:#ffffff;border:1px solid ${color}`;
  return `<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;line-height:16px;white-space:nowrap;${style}">${escapeHtml(label)}</span>`;
}

export function link(href: string, label?: string, opts: { bold?: boolean } = {}): string {
  return `<a href="${escapeHtml(href)}" target="_blank" style="color:${COLORS.link};text-decoration:none;${opts.bold ? "font-weight:600;" : ""}word-break:break-word">${escapeHtml(label ?? href)}</a>`;
}

/** Big call-to-action button (table-based so Outlook renders the colour). */
export function button(href: string, label: string, color: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:separate"><tr>
<td bgcolor="${color}" style="background:${color};border-radius:6px"><a href="${escapeHtml(href)}" target="_blank" style="display:inline-block;padding:10px 18px;font-family:${FONT};font-size:14px;font-weight:600;color:#ffffff;text-decoration:none">${escapeHtml(label)}</a></td>
</tr></table>`;
}

/** A row of number tiles, e.g. Total / New / Recurring. */
export function statTiles(tiles: { label: string; value: string | number; color?: string }[]): string {
  if (!tiles.length) return "";
  const width = Math.floor(100 / tiles.length);
  const cells = tiles
    .map(
      (t) => `<td width="${width}%" valign="top" style="padding:4px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${COLORS.border};border-radius:8px;background:#ffffff"><tr><td style="padding:12px 14px">
<div style="font-size:24px;font-weight:700;line-height:28px;color:${t.color ?? COLORS.text}">${escapeHtml(t.value)}</div>
<div style="font-size:12px;line-height:16px;color:${COLORS.muted};margin-top:2px">${escapeHtml(t.label)}</div>
</td></tr></table></td>`,
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -4px"><tr>${cells}</tr></table>`;
}

/** Section heading with a coloured bar, a count pill and an optional description. */
export function sectionHeading(title: string, opts: { color?: string; count?: number; description?: string } = {}): string {
  const color = opts.color ?? COLORS.text;
  const count = opts.count === undefined ? "" : ` ${badge(String(opts.count), color, `${color}14`)}`;
  const desc = opts.description
    ? `<div style="font-size:12px;line-height:18px;color:${COLORS.muted};margin-top:2px">${escapeHtml(opts.description)}</div>`
    : "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:28px 0 10px"><tr>
<td width="4" style="background:${color};border-radius:2px">&nbsp;</td>
<td style="padding-left:10px"><div style="font-size:16px;font-weight:700;line-height:22px;color:${COLORS.text}">${escapeHtml(title)}${count}</div>${desc}</td>
</tr></table>`;
}

export interface TableColumn {
  header: string;
  align?: "left" | "right" | "center";
  /** Fixed width, e.g. "36" (px) or "18%". */
  width?: string;
  nowrap?: boolean;
}

/** Data table with header row and zebra stripes. Cells are trusted HTML. */
export function dataTable(columns: TableColumn[], rows: string[][]): string {
  const head = columns
    .map(
      (c) =>
        `<th align="${c.align ?? "left"}"${c.width ? ` width="${c.width}"` : ""} style="padding:9px 10px;background:${COLORS.zebra};border-bottom:1px solid ${COLORS.border};font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:${COLORS.muted};white-space:nowrap">${escapeHtml(c.header)}</th>`,
    )
    .join("");
  // Kept compact: a big alert repeats this per row, and Gmail clips emails over ~100 KB.
  const cellStyle = `padding:10px;border-bottom:1px solid ${COLORS.border};font-size:13px;line-height:19px`;
  const body = rows
    .map((cells, i) => {
      const tds = cells
        .map((cell, j) => {
          const c = columns[j] ?? { header: "" };
          const align = c.align && c.align !== "left" ? ` align="${c.align}"` : "";
          return `<td${align} valign="top" style="${cellStyle}${c.nowrap ? ";white-space:nowrap" : ""}">${cell}</td>`;
        })
        .join("");
      return `<tr${i % 2 ? ` bgcolor="${COLORS.zebra}"` : ""}>${tds}</tr>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;border:1px solid ${COLORS.border};border-radius:8px;overflow:hidden"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

/** Label / value list, e.g. the run summary. Values are escaped here. */
export function keyValues(pairs: { label: string; value: string }[]): string {
  const rows = pairs
    .map(
      (p) => `<tr>
<td valign="top" width="42%" style="padding:7px 12px;border-bottom:1px solid ${COLORS.border};font-size:13px;color:${COLORS.muted}">${escapeHtml(p.label)}</td>
<td valign="top" style="padding:7px 12px;border-bottom:1px solid ${COLORS.border};font-size:13px;color:${COLORS.text};font-weight:600">${escapeHtml(p.value)}</td>
</tr>`,
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${COLORS.border};border-radius:8px;overflow:hidden;background:#ffffff">${rows}</table>`;
}

/** Tinted box for warnings or errors. `html` is trusted. */
export function notice(title: string, html: string, color: string, soft: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0 0;background:${soft};border:1px solid ${color}40;border-radius:8px"><tr><td style="padding:12px 16px">
<div style="font-size:13px;font-weight:700;color:${color};margin-bottom:4px">${escapeHtml(title)}</div>
<div style="font-size:13px;line-height:20px;color:${COLORS.text}">${html}</div>
</td></tr></table>`;
}

/** Full email document. `title`, `eyebrow` and `meta` are plain text; the rest is trusted HTML. */
export function renderLayout(opts: {
  /** Hidden preview line shown by inbox lists next to the subject. */
  preheader: string;
  eyebrow: string;
  title: string;
  meta: string;
  accent: string;
  body: string;
  footer: string;
}): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><title>${escapeHtml(opts.title)}</title></head>
<body style="margin:0;padding:0;background:${COLORS.page};font-family:${FONT};color:${COLORS.text};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHtml(opts.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLORS.page}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:820px;background:#ffffff;border:1px solid ${COLORS.border};border-radius:12px;overflow:hidden">
<tr><td bgcolor="${opts.accent}" style="background:${opts.accent};padding:22px 28px">
<div style="font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#ffffff;opacity:.85">${escapeHtml(opts.eyebrow)}</div>
<div style="font-size:22px;font-weight:700;line-height:30px;color:#ffffff;margin-top:6px">${escapeHtml(opts.title)}</div>
<div style="font-size:13px;color:#ffffff;opacity:.9;margin-top:6px">${escapeHtml(opts.meta)}</div>
</td></tr>
<tr><td style="padding:24px 28px 28px">${opts.body}</td></tr>
<tr><td style="padding:16px 28px;background:${COLORS.zebra};border-top:1px solid ${COLORS.border};font-size:12px;line-height:18px;color:${COLORS.muted}">${opts.footer}</td></tr>
</table>
</td></tr></table>
</body></html>`;
}
