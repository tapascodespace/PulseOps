export type RiskLevel = "green" | "amber" | "red";

export const riskColors: Record<
  RiskLevel,
  { primary: string; dim: string; glow: string; text: string }
> = {
  green: {
    primary: "#32A467",
    dim: "#238551",
    glow: "rgba(50, 164, 103, 0.15)",
    text: "#72CA9B",
  },
  amber: {
    primary: "#EC9A3C",
    dim: "#C87619",
    glow: "rgba(236, 154, 60, 0.12)",
    text: "#FBB360",
  },
  red: {
    primary: "#E76A6E",
    dim: "#CD4246",
    glow: "rgba(231, 106, 110, 0.12)",
    text: "#FA999C",
  },
};

export function riskBgClass(level: RiskLevel): string {
  switch (level) {
    case "green":
      return "bg-[rgba(50,164,103,0.1)]";
    case "amber":
      return "bg-[rgba(236,154,60,0.08)]";
    case "red":
      return "bg-[rgba(231,106,110,0.08)]";
  }
}

export function riskBorderClass(level: RiskLevel): string {
  switch (level) {
    case "green":
      return "border-[#238551]";
    case "amber":
      return "border-[#C87619]";
    case "red":
      return "border-[#CD4246]";
  }
}
