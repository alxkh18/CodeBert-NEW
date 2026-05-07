import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const lovableApiKey = Deno.env.get("LOVABLE_API_KEY");

    if (!lovableApiKey) throw new Error("LOVABLE_API_KEY not configured");

    const supabaseUser = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader ?? "" } },
    });
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    const { data: { user }, error: authError } = await supabaseUser.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Check faculty role
    const { data: roleData } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .eq("role", "faculty")
      .maybeSingle();

    if (!roleData) {
      return new Response(JSON.stringify({ error: "Faculty access required" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { submissions, batch_name } = await req.json();
    // submissions: Array<{ code, language, topic, filename, student_label }>

    if (!submissions || !Array.isArray(submissions) || submissions.length === 0) {
      throw new Error("submissions array required");
    }

    if (submissions.length > 20) {
      throw new Error("Maximum 20 submissions per batch (to stay within edge function timeout)");
    }

    // Process all submissions in PARALLEL to avoid 60s timeout
    const results = await Promise.all(
      submissions.map(async (sub: any) => {
        try {
          const { data: submission, error: subErr } = await supabaseAdmin
            .from("submissions")
            .insert({
              user_id: user.id,
              code: sub.code,
              language: sub.language || "python",
              topic: sub.topic || null,
              filename: sub.filename || null,
              batch_name: batch_name || null,
            })
            .select()
            .single();

          if (subErr) {
            return { filename: sub.filename, error: subErr.message };
          }

          const evaluation = await evaluateCode(submission, lovableApiKey);

          const overall_score =
            0.5 * evaluation.semantic_score +
            0.3 * evaluation.structural_score +
            0.2 * evaluation.syntax_score;

          await supabaseAdmin.from("results").upsert({
            submission_id: submission.id,
            overall_score: Math.round(overall_score * 100) / 100,
            semantic_score: evaluation.semantic_score,
            structural_score: evaluation.structural_score,
            syntax_score: evaluation.syntax_score,
            feedback: evaluation.general_feedback,
            concept_feedback: evaluation.concept_feedback,
          }, { onConflict: "submission_id" });

          return {
            filename: sub.filename,
            student_label: sub.student_label,
            submission_id: submission.id,
            overall_score: Math.round(overall_score * 100) / 100,
            semantic_score: evaluation.semantic_score,
            structural_score: evaluation.structural_score,
            syntax_score: evaluation.syntax_score,
          };
        } catch (e) {
          console.error(`Failed to evaluate ${sub.filename}:`, e);
          return { filename: sub.filename, student_label: sub.student_label, error: e instanceof Error ? e.message : "Failed" };
        }
      })
    );

    return new Response(JSON.stringify({ results, total: submissions.length, evaluated: results.filter(r => !r.error).length }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("batch-evaluate error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

async function evaluateCode(submission: any, apiKey: string) {
  const systemPrompt = `You are an expert code evaluator. Evaluate code based on semantic understanding and structural analysis WITHOUT executing it. Respond using the submit_evaluation tool.

Criteria:
1. Semantic Score (0-10): How well code logic matches intended solution
2. Structural Score (0-10): Code structure quality
3. Syntax Score (0-10): Syntax correctness and style

Concepts to analyze: loops, conditionals, recursion, arrays, functions, error_handling
Each concept gets: status (correct/partial/missing/incorrect) + message`;

  const userPrompt = `Evaluate this ${submission.language} code for topic "${submission.topic || "general"}":

\`\`\`${submission.language}
${submission.code}
\`\`\``;

  const resp = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "google/gemini-3-flash-preview",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      tools: [{
        type: "function",
        function: {
          name: "submit_evaluation",
          description: "Submit evaluation results",
          parameters: {
            type: "object",
            properties: {
              semantic_score: { type: "number" },
              structural_score: { type: "number" },
              syntax_score: { type: "number" },
              concept_feedback: {
                type: "object",
                properties: Object.fromEntries(
                  ["loops", "conditionals", "recursion", "arrays", "functions", "error_handling"].map(k => [k, {
                    type: "object",
                    properties: { status: { type: "string", enum: ["correct", "partial", "missing", "incorrect"] }, message: { type: "string" } },
                    required: ["status", "message"],
                  }])
                ),
                required: ["loops", "conditionals", "recursion", "arrays", "functions", "error_handling"],
              },
              general_feedback: { type: "array", items: { type: "string" } },
            },
            required: ["semantic_score", "structural_score", "syntax_score", "concept_feedback", "general_feedback"],
          },
        },
      }],
      tool_choice: { type: "function", function: { name: "submit_evaluation" } },
    }),
  });

  if (!resp.ok) throw new Error(`AI error: ${resp.status}`);
  const data = await resp.json();
  const toolCall = data.choices?.[0]?.message?.tool_calls?.[0];
  if (!toolCall) throw new Error("No evaluation from AI");
  return JSON.parse(toolCall.function.arguments);
}
