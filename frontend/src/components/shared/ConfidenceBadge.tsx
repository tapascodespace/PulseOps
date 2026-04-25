type ConfidenceBadgeProps = {
  confidence: string;
};

const confidenceColors: Record<string, { bg: string; text: string; border: string }> = {
  High: { bg: "rgba(50,164,103,0.1)", text: "#72CA9B", border: "#238551" },
  Medium: { bg: "rgba(236,154,60,0.08)", text: "#FBB360", border: "#C87619" },
  Low: { bg: "rgba(231,106,110,0.08)", text: "#FA999C", border: "#CD4246" },
};

export function ConfidenceBadge({ confidence }: ConfidenceBadgeProps) {
  const c = confidenceColors[confidence] || confidenceColors.Medium;
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.05em]"
      style={{ backgroundColor: c.bg, color: c.text, border: `1px solid ${c.border}` }}
    >
      {confidence}
    </span>
  );
}
