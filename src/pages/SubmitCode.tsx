import { useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { Upload, Loader2, Sparkles } from "lucide-react";
import DashboardLayout from "@/components/DashboardLayout";
import ScoreGauge from "@/components/ScoreGauge";
import ConceptFeedback from "@/components/ConceptFeedback";

interface EvalResult {
  overall_score: number;
  semantic_score: number;
  structural_score: number;
  syntax_score: number;
  feedback: string[];
  concept_feedback: Record<string, { status: "correct" | "partial" | "missing" | "incorrect"; message: string }>;
}

export default function SubmitCode() {
  const { user } = useAuth();
  const [code, setCode] = useState("");
  const [language, setLanguage] = useState("python");
  const [topic, setTopic] = useState("");
  const [evaluating, setEvaluating] = useState(false);
  const [result, setResult] = useState<EvalResult | null>(null);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setCode(ev.target?.result as string);
    reader.readAsText(file);

    const ext = file.name.split(".").pop()?.toLowerCase();
    if (ext === "py") setLanguage("python");
    else if (ext === "js" || ext === "ts") setLanguage("javascript");
    else if (ext === "java") setLanguage("java");
    else if (ext === "c" || ext === "cpp") setLanguage("cpp");
  };

  const pollForResult = useCallback(async (submissionId: string): Promise<EvalResult> => {
    const maxAttempts = 30;
    for (let i = 0; i < maxAttempts; i++) {
      await new Promise((r) => setTimeout(r, 2000));

      const { data } = await supabase
        .from("results")
        .select("*")
        .eq("submission_id", submissionId)
        .maybeSingle();

      if (data) {
        if (data.overall_score === -1) {
          throw new Error((data.feedback as any)?.[0] || "Evaluation failed");
        }
        return {
          overall_score: data.overall_score,
          semantic_score: data.semantic_score ?? 0,
          structural_score: data.structural_score ?? 0,
          syntax_score: data.syntax_score ?? 0,
          feedback: (data.feedback as string[]) || [],
          concept_feedback: (data.concept_feedback as any) || {},
        };
      }
    }
    throw new Error("Evaluation timed out. Please try again.");
  }, []);

  const handleSubmit = async () => {
    if (!code.trim()) {
      toast.error("Please enter or upload code");
      return;
    }
    setEvaluating(true);
    setResult(null);

    try {
      const { data: submission, error: subErr } = await supabase
        .from("submissions")
        .insert({ user_id: user!.id, code, language, topic: topic || null })
        .select()
        .single();
      if (subErr) throw subErr;

      // Kick off evaluation (returns immediately)
      const { error } = await supabase.functions.invoke("evaluate", {
        body: { submission_id: submission.id },
      });
      if (error) throw error;

      // Poll for results
      const evalResult = await pollForResult(submission.id);
      setResult(evalResult);
      toast.success("Code evaluated successfully!");
    } catch (err: any) {
      toast.error(err.message || "Evaluation failed");
    } finally {
      setEvaluating(false);
    }
  };

  return (
    <DashboardLayout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Submit Code</h1>
          <p className="text-muted-foreground">Upload or paste your code for AI-powered evaluation</p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Upload className="h-5 w-5 text-primary" />
              Code Submission
            </CardTitle>
            <CardDescription>Paste your code or upload a file</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">Language</label>
                <Select value={language} onValueChange={setLanguage}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="python">Python</SelectItem>
                    <SelectItem value="javascript">JavaScript</SelectItem>
                    <SelectItem value="java">Java</SelectItem>
                    <SelectItem value="cpp">C/C++</SelectItem>
                    <SelectItem value="csharp">C#</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">Topic</label>
                <Input
                  placeholder="e.g., arrays, recursion, sorting"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Upload File</label>
              <Input type="file" accept=".py,.js,.ts,.java,.c,.cpp,.cs,.txt" onChange={handleFileUpload} />
            </div>

            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Code</label>
              <Textarea
                className="font-mono text-sm min-h-[250px] bg-muted/50"
                placeholder="Paste your code here..."
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>

            <Button onClick={handleSubmit} disabled={evaluating} className="w-full">
              {evaluating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Evaluating with AI...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Evaluate Code
                </>
              )}
            </Button>
          </CardContent>
        </Card>

        {result && (
          <div className="space-y-6 animate-fade-in">
            <Card>
              <CardHeader>
                <CardTitle>Evaluation Results</CardTitle>
                <CardDescription>
                  Score breakdown: 50% semantic + 30% structural + 20% syntax
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap justify-center gap-8 py-4">
                  <ScoreGauge score={result.overall_score} label="Overall" size="lg" />
                  <ScoreGauge score={result.semantic_score} label="Semantic" />
                  <ScoreGauge score={result.structural_score} label="Structural" />
                  <ScoreGauge score={result.syntax_score} label="Syntax" />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Concept-Level Feedback</CardTitle>
                <CardDescription>Detailed analysis of programming concepts used</CardDescription>
              </CardHeader>
              <CardContent>
                <ConceptFeedback concepts={result.concept_feedback} />
              </CardContent>
            </Card>

            {result.feedback?.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle>General Feedback</CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-2">
                    {result.feedback.map((f, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm text-muted-foreground">
                        <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
                        {f}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
