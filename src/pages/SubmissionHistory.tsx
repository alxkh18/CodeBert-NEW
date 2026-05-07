import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import DashboardLayout from "@/components/DashboardLayout";
import ScoreGauge from "@/components/ScoreGauge";
import ConceptFeedback from "@/components/ConceptFeedback";
import { Clock, ChevronDown, ChevronUp, Code2, FolderOpen } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLocation } from "react-router-dom";

interface SubmissionWithResult {
  id: string;
  code: string;
  language: string;
  topic: string | null;
  filename: string | null;
  batch_name: string | null;
  created_at: string;
  results:
    | {
        overall_score: number;
        semantic_score: number | null;
        structural_score: number | null;
        syntax_score: number | null;
        feedback: any;
        concept_feedback: any;
      }
    | {
        overall_score: number;
        semantic_score: number | null;
        structural_score: number | null;
        syntax_score: number | null;
        feedback: any;
        concept_feedback: any;
      }[]
    | null;
}

export default function SubmissionHistory() {
  const { user, role } = useAuth();
  const location = useLocation();
  const isAllSubmissionsView = location.pathname === "/students";
  const [submissions, setSubmissions] = useState<SubmissionWithResult[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [batchFilter, setBatchFilter] = useState<string>("all");

  useEffect(() => {
    const fetchSubmissions = async () => {
      let query = supabase
        .from("submissions")
        .select("*, results(*)")
        .order("created_at", { ascending: false });

      if (!isAllSubmissionsView) {
        query = query.eq("user_id", user!.id);
      }

      const { data } = await query;
      setSubmissions((data as any) || []);
      setLoading(false);
    };
    if (user) fetchSubmissions();
  }, [user, isAllSubmissionsView]);

  const batches = useMemo(() => {
    const set = new Set<string>();
    submissions.forEach((s) => s.batch_name && set.add(s.batch_name));
    return Array.from(set);
  }, [submissions]);

  const filteredSubmissions = useMemo(() => {
    if (batchFilter === "all") return submissions;
    if (batchFilter === "__none__") return submissions.filter((s) => !s.batch_name);
    return submissions.filter((s) => s.batch_name === batchFilter);
  }, [submissions, batchFilter]);

  const getScoreColor = (score: number) => {
    if (score >= 7) return "bg-success/10 text-success";
    if (score >= 4) return "bg-warning/10 text-warning";
    return "bg-destructive/10 text-destructive";
  };

  return (
    <DashboardLayout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">
            {isAllSubmissionsView ? "All Submissions" : "My Submissions"}
          </h1>
          <p className="text-muted-foreground">
            {isAllSubmissionsView ? "View all student submissions" : "Your submission history and results"}
          </p>
        </div>

        {batches.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground mr-1 flex items-center gap-1">
              <FolderOpen className="h-3.5 w-3.5" /> Batches:
            </span>
            <Button
              variant={batchFilter === "all" ? "default" : "outline"}
              size="sm"
              onClick={() => setBatchFilter("all")}
            >
              All ({submissions.length})
            </Button>
            {batches.map((b) => {
              const count = submissions.filter((s) => s.batch_name === b).length;
              return (
                <Button
                  key={b}
                  variant={batchFilter === b ? "default" : "outline"}
                  size="sm"
                  onClick={() => setBatchFilter(b)}
                >
                  {b} ({count})
                </Button>
              );
            })}
            <Button
              variant={batchFilter === "__none__" ? "default" : "outline"}
              size="sm"
              onClick={() => setBatchFilter("__none__")}
            >
              Ungrouped
            </Button>
          </div>
        )}

        {loading ? (
          <div className="text-center py-12 text-muted-foreground">Loading...</div>
        ) : filteredSubmissions.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12 text-muted-foreground">
              <Code2 className="h-12 w-12 mb-4 opacity-40" />
              <p className="text-lg font-medium">No submissions yet</p>
              <p className="text-sm">Submit your first code to get started</p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {filteredSubmissions.map((sub) => {
              const result = Array.isArray(sub.results) ? sub.results[0] : sub.results;
              const isExpanded = expanded === sub.id;
              return (
                <Card key={sub.id} className="overflow-hidden">
                  <button
                    onClick={() => setExpanded(isExpanded ? null : sub.id)}
                    className="w-full text-left"
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3 flex-wrap">
                          <Badge variant="outline" className="capitalize">{sub.language}</Badge>
                          {sub.topic && <Badge variant="secondary">{sub.topic}</Badge>}
                          {sub.batch_name && (
                            <Badge className="bg-primary/10 text-primary hover:bg-primary/20 border-0">
                              <FolderOpen className="h-3 w-3 mr-1" />
                              {sub.batch_name}
                            </Badge>
                          )}
                          {sub.filename && (
                            <span className="text-xs text-muted-foreground truncate max-w-[200px]">{sub.filename}</span>
                          )}
                          <span className="flex items-center gap-1 text-xs text-muted-foreground">
                            <Clock className="h-3 w-3" />
                            {new Date(sub.created_at).toLocaleDateString()}
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          {result && (
                            <span className={cn("text-sm font-bold px-3 py-1 rounded-full", getScoreColor(result.overall_score))}>
                              {result.overall_score.toFixed(1)}/10
                            </span>
                          )}
                          {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </div>
                      </div>
                    </CardHeader>
                  </button>

                  {isExpanded && result && (
                    <CardContent className="pt-0 space-y-6 animate-fade-in">
                      <div className="flex flex-wrap justify-center gap-6 py-4">
                        <ScoreGauge score={result.overall_score} label="Overall" size="md" />
                        <ScoreGauge score={result.semantic_score ?? 0} label="Semantic" size="sm" />
                        <ScoreGauge score={result.structural_score ?? 0} label="Structural" size="sm" />
                        <ScoreGauge score={result.syntax_score ?? 0} label="Syntax" size="sm" />
                      </div>

                      {result.concept_feedback && (
                        <ConceptFeedback concepts={result.concept_feedback as any} />
                      )}

                      <div>
                        <h4 className="text-sm font-medium text-foreground mb-2">Submitted Code</h4>
                        <pre className="rounded-lg bg-muted/50 p-4 text-xs overflow-x-auto max-h-48">
                          <code>{sub.code}</code>
                        </pre>
                      </div>
                    </CardContent>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
