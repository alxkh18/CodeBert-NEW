import { CheckCircle2, AlertTriangle, XCircle, MinusCircle } from "lucide-react";
import { cn } from "@/lib/utils";

interface ConceptItem {
  status: "correct" | "partial" | "missing" | "incorrect";
  message: string;
}

interface ConceptFeedbackProps {
  concepts: Record<string, ConceptItem>;
}

const statusConfig = {
  correct: { icon: CheckCircle2, color: "text-success", bg: "bg-success/10", label: "Correct" },
  partial: { icon: AlertTriangle, color: "text-warning", bg: "bg-warning/10", label: "Partial" },
  missing: { icon: MinusCircle, color: "text-muted-foreground", bg: "bg-muted", label: "Missing" },
  incorrect: { icon: XCircle, color: "text-destructive", bg: "bg-destructive/10", label: "Incorrect" },
};

const conceptLabels: Record<string, string> = {
  loops: "Loops",
  conditionals: "Conditionals",
  recursion: "Recursion",
  arrays: "Arrays & Data Structures",
  functions: "Functions",
  error_handling: "Error Handling",
};

export default function ConceptFeedback({ concepts }: ConceptFeedbackProps) {
  return (
    <div className="space-y-3">
      {Object.entries(concepts).map(([key, item]) => {
        const config = statusConfig[item.status];
        const Icon = config.icon;
        return (
          <div
            key={key}
            className={cn(
              "flex items-start gap-3 rounded-lg border p-3 transition-all",
              config.bg
            )}
          >
            <Icon className={cn("h-5 w-5 mt-0.5 shrink-0", config.color)} />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-medium text-sm text-foreground">
                  {conceptLabels[key] || key}
                </span>
                <span className={cn("text-xs px-2 py-0.5 rounded-full font-medium", config.bg, config.color)}>
                  {config.label}
                </span>
              </div>
              <p className="text-sm text-muted-foreground mt-1">{item.message}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
