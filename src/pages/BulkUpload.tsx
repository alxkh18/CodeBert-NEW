import { useState, useCallback, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { Upload, FileText, Loader2, CheckCircle2, XCircle, FolderUp } from "lucide-react";
import DashboardLayout from "@/components/DashboardLayout";

interface FileEntry {
  name: string;
  code: string;
  topic: string;
  studentLabel: string;
}

interface BatchResult {
  filename: string;
  student_label?: string;
  overall_score?: number;
  semantic_score?: number;
  structural_score?: number;
  syntax_score?: number;
  error?: string;
}

function parseFilename(name: string): { year: string; id: string; row: string; topic: string } {
  // Format: YY_ID_row_topic.txt  e.g., 21_002_C_array.txt
  const base = name.replace(/\.[^.]+$/, "");
  const parts = base.split("_");
  if (parts.length >= 4) {
    return { year: parts[0], id: parts[1], row: parts[2], topic: parts.slice(3).join("_") };
  }
  return { year: "", id: "", row: "", topic: base };
}

function detectLanguage(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase();
  if (ext === "py") return "python";
  if (ext === "js" || ext === "ts") return "javascript";
  if (ext === "java") return "java";
  if (ext === "c" || ext === "cpp") return "cpp";
  if (ext === "cs") return "csharp";
  return "python";
}

export default function BulkUpload() {
  const [codeFiles, setCodeFiles] = useState<FileEntry[]>([]);
  const [defaultLanguage, setDefaultLanguage] = useState("python");
  const [batchName, setBatchName] = useState("");
  const [evaluating, setEvaluating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<BatchResult[]>([]);
  const [lastBatchName, setLastBatchName] = useState("");

  // Restore persisted results
  useEffect(() => {
    const saved = localStorage.getItem("bulkUpload:lastResults");
    if (saved) {
      try {
        const { results, batchName } = JSON.parse(saved);
        if (Array.isArray(results)) setResults(results);
        if (batchName) setLastBatchName(batchName);
      } catch {}
    }
  }, []);

  const handleCodeFilesUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const entries: FileEntry[] = [];
    for (const file of files) {
      const text = await file.text();
      const parsed = parseFilename(file.name);
      entries.push({
        name: file.name,
        code: text,
        topic: parsed.topic,
        studentLabel: parsed.id ? `${parsed.year}_${parsed.id}_${parsed.row}` : file.name,
      });
    }
    setCodeFiles(entries);
    setResults([]);
    toast.success(`${entries.length} code files loaded`);
  }, []);

  const handleBatchEvaluate = async () => {
    if (codeFiles.length === 0) {
      toast.error("Please upload code files first");
      return;
    }

    setEvaluating(true);
    setProgress(0);
    setResults([]);

    try {
      // Process in chunks of 5 (parallel inside the function, sequential between chunks)
      const chunkSize = 5;
      const allResults: BatchResult[] = [];

      for (let i = 0; i < codeFiles.length; i += chunkSize) {
        const chunk = codeFiles.slice(i, i + chunkSize);
        const submissions = chunk.map((f) => ({
          code: f.code,
          language: detectLanguage(f.name) || defaultLanguage,
          topic: f.topic,
          filename: f.name,
          student_label: f.studentLabel,
        }));

        const { data, error } = await supabase.functions.invoke("batch-evaluate", {
          body: { submissions, batch_name: batchName.trim() || null },
        });

        if (error) throw error;
        if (data?.results) allResults.push(...data.results);
        setProgress(Math.round(((i + chunk.length) / codeFiles.length) * 100));
      }

      setResults(allResults);
      setLastBatchName(batchName.trim());
      localStorage.setItem(
        "bulkUpload:lastResults",
        JSON.stringify({ results: allResults, batchName: batchName.trim() })
      );
      const evaluated = allResults.filter((r) => !r.error).length;
      toast.success(`Batch complete: ${evaluated}/${codeFiles.length} evaluated`);
    } catch (err: any) {
      toast.error(err.message || "Batch evaluation failed");
    } finally {
      setEvaluating(false);
    }
  };

  const successCount = results.filter((r) => !r.error).length;
  const errorCount = results.filter((r) => r.error).length;
  const avgScore = successCount > 0
    ? results.filter((r) => !r.error).reduce((s, r) => s + (r.overall_score || 0), 0) / successCount
    : 0;

  return (
    <DashboardLayout>
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Bulk Dataset Upload</h1>
          <p className="text-muted-foreground">
            Upload student code files for batch AI evaluation
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FolderUp className="h-5 w-5 text-primary" />
              Upload Code Files
            </CardTitle>
            <CardDescription>
              Select multiple code files (e.g., YY_ID_row_topic.txt format). Topics and student IDs are auto-parsed from filenames.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">Code Files</label>
                <Input
                  type="file"
                  multiple
                  accept=".py,.js,.ts,.java,.c,.cpp,.cs,.txt"
                  onChange={handleCodeFilesUpload}
                />
              </div>
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">Default Language</label>
                <Select value={defaultLanguage} onValueChange={setDefaultLanguage}>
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
            </div>

            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">
                Batch / Category Name <span className="text-muted-foreground font-normal">(optional — group these submissions in history)</span>
              </label>
              <Input
                type="text"
                placeholder="e.g., Midterm 2024, Week 5 Arrays Assignment"
                value={batchName}
                onChange={(e) => setBatchName(e.target.value)}
              />
            </div>

            {codeFiles.length > 0 && (
              <div className="rounded-lg border border-border bg-muted/30 p-4">
                <div className="flex items-center gap-2 mb-2">
                  <FileText className="h-4 w-4 text-primary" />
                  <span className="text-sm font-medium text-foreground">{codeFiles.length} files loaded</span>
                </div>
                <div className="max-h-40 overflow-y-auto space-y-1">
                  {codeFiles.map((f, i) => (
                    <div key={i} className="text-xs text-muted-foreground flex justify-between">
                      <span className="truncate">{f.name}</span>
                      <span className="text-primary ml-2 shrink-0">{f.topic}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {evaluating && (
              <div className="space-y-2">
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span>Evaluating...</span>
                  <span>{progress}%</span>
                </div>
                <Progress value={progress} />
              </div>
            )}

            <Button onClick={handleBatchEvaluate} disabled={evaluating || codeFiles.length === 0} className="w-full">
              {evaluating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Evaluating {codeFiles.length} files...
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" />
                  Evaluate All ({codeFiles.length} files)
                </>
              )}
            </Button>
          </CardContent>
        </Card>

        {results.length > 0 && (
          <div className="space-y-4 animate-fade-in">
            <Card>
              <CardHeader>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <CardTitle>
                      Batch Results Summary
                      {lastBatchName && (
                        <span className="ml-2 text-sm font-normal text-primary">· {lastBatchName}</span>
                      )}
                    </CardTitle>
                    <CardDescription>
                      {successCount} evaluated, {errorCount} failed, avg score: {avgScore.toFixed(1)}/10
                    </CardDescription>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setResults([]);
                      setLastBatchName("");
                      localStorage.removeItem("bulkUpload:lastResults");
                    }}
                  >
                    Clear
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="text-left py-2 px-3 text-muted-foreground font-medium">File</th>
                        <th className="text-left py-2 px-3 text-muted-foreground font-medium">Student</th>
                        <th className="text-center py-2 px-3 text-muted-foreground font-medium">Overall</th>
                        <th className="text-center py-2 px-3 text-muted-foreground font-medium">Semantic</th>
                        <th className="text-center py-2 px-3 text-muted-foreground font-medium">Structural</th>
                        <th className="text-center py-2 px-3 text-muted-foreground font-medium">Syntax</th>
                        <th className="text-center py-2 px-3 text-muted-foreground font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {results.map((r, i) => (
                        <tr key={i} className="border-b border-border/50 hover:bg-muted/30">
                          <td className="py-2 px-3 text-foreground truncate max-w-[200px]">{r.filename}</td>
                          <td className="py-2 px-3 text-muted-foreground">{r.student_label || "-"}</td>
                          <td className="py-2 px-3 text-center font-medium text-foreground">
                            {r.error ? "-" : r.overall_score?.toFixed(1)}
                          </td>
                          <td className="py-2 px-3 text-center text-muted-foreground">
                            {r.error ? "-" : r.semantic_score}
                          </td>
                          <td className="py-2 px-3 text-center text-muted-foreground">
                            {r.error ? "-" : r.structural_score}
                          </td>
                          <td className="py-2 px-3 text-center text-muted-foreground">
                            {r.error ? "-" : r.syntax_score}
                          </td>
                          <td className="py-2 px-3 text-center">
                            {r.error ? (
                              <span className="inline-flex items-center gap-1 text-destructive text-xs">
                                <XCircle className="h-3.5 w-3.5" /> Failed
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-primary text-xs">
                                <CheckCircle2 className="h-3.5 w-3.5" /> Done
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
