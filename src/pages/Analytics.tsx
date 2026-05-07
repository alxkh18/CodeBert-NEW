import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import DashboardLayout from "@/components/DashboardLayout";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line } from "recharts";
import { BarChart3, Users, TrendingUp, AlertTriangle } from "lucide-react";

const COLORS = ["hsl(160,60%,45%)", "hsl(38,92%,55%)", "hsl(0,72%,55%)", "hsl(230,75%,55%)", "hsl(200,80%,55%)"];

export default function Analytics() {
  const [stats, setStats] = useState({
    totalSubmissions: 0,
    avgScore: 0,
    topicData: [] as { topic: string; avg: number; count: number }[],
    conceptErrors: [] as { name: string; value: number }[],
    scoreDistribution: [] as { range: string; count: number }[],
    trendData: [] as { date: string; avg: number }[],
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchAnalytics = async () => {
      // Get all submissions with results
      const { data: submissions } = await supabase
        .from("submissions")
        .select("*, results(*)");

      if (!submissions) { setLoading(false); return; }

      const withResults = submissions.filter((s: any) => s.results && s.results.overall_score != null && s.results.overall_score >= 0);
      const totalSubmissions = submissions.length;
      const avgScore = withResults.length > 0
        ? withResults.reduce((sum: number, s: any) => sum + (s.results?.overall_score || 0), 0) / withResults.length
        : 0;

      // Topic-wise averages
      const topicMap = new Map<string, { total: number; count: number }>();
      withResults.forEach((s: any) => {
        const t = s.topic || "General";
        const existing = topicMap.get(t) || { total: 0, count: 0 };
        existing.total += s.results?.overall_score || 0;
        existing.count++;
        topicMap.set(t, existing);
      });
      const topicData = Array.from(topicMap.entries()).map(([topic, d]) => ({
        topic,
        avg: Math.round((d.total / d.count) * 10) / 10,
        count: d.count,
      }));

      // Concept error distribution
      const conceptCounts: Record<string, number> = {};
      withResults.forEach((s: any) => {
        const cf = s.results?.concept_feedback;
        if (cf && typeof cf === "object") {
          Object.entries(cf).forEach(([key, val]: [string, any]) => {
            if (val?.status === "incorrect" || val?.status === "missing") {
              conceptCounts[key] = (conceptCounts[key] || 0) + 1;
            }
          });
        }
      });
      const conceptErrors = Object.entries(conceptCounts)
        .map(([name, value]) => ({ name, value }))
        .sort((a, b) => b.value - a.value);

      // Score distribution
      const ranges = ["0-2", "2-4", "4-6", "6-8", "8-10"];
      const scoreDist = ranges.map((range) => ({ range, count: 0 }));
      withResults.forEach((s: any) => {
        const score = s.results?.overall_score || 0;
        const idx = Math.min(Math.floor(score / 2), 4);
        scoreDist[idx].count++;
      });

      // Trend (by date)
      const dateMap = new Map<string, { total: number; count: number }>();
      withResults.forEach((s: any) => {
        const date = new Date(s.created_at).toLocaleDateString();
        const existing = dateMap.get(date) || { total: 0, count: 0 };
        existing.total += s.results?.overall_score || 0;
        existing.count++;
        dateMap.set(date, existing);
      });
      const trendData = Array.from(dateMap.entries())
        .map(([date, d]) => ({ date, avg: Math.round((d.total / d.count) * 10) / 10 }))
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

      setStats({ totalSubmissions, avgScore, topicData, conceptErrors, scoreDistribution: scoreDist, trendData });
      setLoading(false);
    };
    fetchAnalytics();
  }, []);

  if (loading) {
    return (
      <DashboardLayout>
        <div className="text-center py-12 text-muted-foreground">Loading analytics...</div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Analytics Dashboard</h1>
          <p className="text-muted-foreground">Class performance insights and trends</p>
        </div>

        {/* Summary cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="rounded-lg bg-primary/10 p-2.5">
                  <Users className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-foreground">{stats.totalSubmissions}</p>
                  <p className="text-sm text-muted-foreground">Total Submissions</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="rounded-lg bg-success/10 p-2.5">
                  <TrendingUp className="h-5 w-5 text-success" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-foreground">{stats.avgScore.toFixed(1)}</p>
                  <p className="text-sm text-muted-foreground">Average Score</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="rounded-lg bg-info/10 p-2.5">
                  <BarChart3 className="h-5 w-5 text-info" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-foreground">{stats.topicData.length}</p>
                  <p className="text-sm text-muted-foreground">Topics Covered</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="rounded-lg bg-warning/10 p-2.5">
                  <AlertTriangle className="h-5 w-5 text-warning" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-foreground">{stats.conceptErrors.length}</p>
                  <p className="text-sm text-muted-foreground">Weak Concepts</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Topic-wise Average Scores</CardTitle>
              <CardDescription>Average score per programming topic</CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={stats.topicData}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis dataKey="topic" className="text-xs" />
                  <YAxis domain={[0, 10]} />
                  <Tooltip />
                  <Bar dataKey="avg" fill="hsl(230,75%,55%)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Common Concept Errors</CardTitle>
              <CardDescription>Most frequent mistakes by concept</CardDescription>
            </CardHeader>
            <CardContent>
              {stats.conceptErrors.length > 0 ? (
                <ResponsiveContainer width="100%" height={300}>
                  <PieChart>
                    <Pie
                      data={stats.conceptErrors}
                      cx="50%"
                      cy="50%"
                      labelLine={false}
                      label={({ name, value }) => `${name}: ${value}`}
                      outerRadius={100}
                      dataKey="value"
                    >
                      {stats.conceptErrors.map((_, i) => (
                        <Cell key={i} fill={COLORS[i % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex items-center justify-center h-[300px] text-muted-foreground">
                  No error data yet
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Score Distribution</CardTitle>
              <CardDescription>How scores are distributed across submissions</CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={stats.scoreDistribution}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis dataKey="range" />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="count" fill="hsl(160,60%,45%)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Performance Trend</CardTitle>
              <CardDescription>Average score over time</CardDescription>
            </CardHeader>
            <CardContent>
              {stats.trendData.length > 0 ? (
                <ResponsiveContainer width="100%" height={300}>
                  <LineChart data={stats.trendData}>
                    <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                    <XAxis dataKey="date" className="text-xs" />
                    <YAxis domain={[0, 10]} />
                    <Tooltip />
                    <Line type="monotone" dataKey="avg" stroke="hsl(200,80%,55%)" strokeWidth={2} dot={{ r: 4 }} />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex items-center justify-center h-[300px] text-muted-foreground">
                  No trend data yet
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
}
