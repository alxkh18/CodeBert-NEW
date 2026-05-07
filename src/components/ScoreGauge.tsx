import { cn } from "@/lib/utils";

interface ScoreGaugeProps {
  score: number;
  maxScore?: number;
  label: string;
  size?: "sm" | "md" | "lg";
}

export default function ScoreGauge({ score, maxScore = 10, label, size = "md" }: ScoreGaugeProps) {
  const pct = (score / maxScore) * 100;
  const circumference = 2 * Math.PI * 40;
  const offset = circumference - (pct / 100) * circumference;

  const sizeMap = { sm: "w-20 h-20", md: "w-28 h-28", lg: "w-36 h-36" };
  const textSize = { sm: "text-lg", md: "text-2xl", lg: "text-3xl" };

  const getColor = () => {
    if (pct >= 70) return "text-score-high";
    if (pct >= 40) return "text-score-medium";
    return "text-score-low";
  };

  return (
    <div className="flex flex-col items-center gap-2">
      <div className={cn("relative", sizeMap[size])}>
        <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="40" fill="none" strokeWidth="8" className="stroke-muted" />
          <circle
            cx="50"
            cy="50"
            r="40"
            fill="none"
            strokeWidth="8"
            strokeLinecap="round"
            className={cn("transition-all duration-1000 ease-out", getColor())}
            style={{
              strokeDasharray: circumference,
              strokeDashoffset: offset,
              stroke: "currentColor",
            }}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className={cn("font-bold", textSize[size], getColor())}>
            {score.toFixed(1)}
          </span>
        </div>
      </div>
      <span className="text-sm font-medium text-muted-foreground">{label}</span>
    </div>
  );
}
