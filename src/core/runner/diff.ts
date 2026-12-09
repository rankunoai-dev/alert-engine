import type { FindingTypeMeta, RawFinding, ReportFinding } from "@/engines/types";

/**
 * Marks each finding New or Recurring by comparing its fingerprint with the
 * fingerprints of the monitor's previous completed run, and attaches its
 * severity: the finding's own, else the one declared for its type.
 */
export function annotateFindings(
  findings: RawFinding[],
  previousFingerprints: ReadonlySet<string>,
  findingTypes: Record<string, FindingTypeMeta>,
): ReportFinding[] {
  const seen = new Set<string>();
  const out: ReportFinding[] = [];
  for (const f of findings) {
    if (seen.has(f.fingerprint)) continue; // engines should dedupe, but never store duplicates
    seen.add(f.fingerprint);
    out.push({
      ...f,
      severity: f.severity ?? findingTypes[f.type]?.severity ?? "warning",
      isNew: !previousFingerprints.has(f.fingerprint),
    });
  }
  return out;
}
