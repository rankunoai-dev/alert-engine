const STYLES: Record<string, string> = {
  success: "bg-green-100 text-green-800",
  partial: "bg-amber-100 text-amber-800",
  failed: "bg-red-100 text-red-800",
  running: "bg-blue-100 text-blue-800",
  critical: "bg-red-600 text-white",
  high: "bg-orange-100 text-orange-800",
  warning: "bg-amber-100 text-amber-800",
  info: "bg-gray-100 text-gray-700",
  new: "bg-red-600 text-white",
  recurring: "bg-gray-200 text-gray-700",
  enabled: "bg-green-100 text-green-800",
  pending: "bg-amber-100 text-amber-900",
  disabled: "bg-gray-200 text-gray-600",
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${STYLES[status] ?? STYLES.info}`}>
      {label ?? status}
    </span>
  );
}
