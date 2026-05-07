import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

async function processEvaluation(submissionId: string) {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const lovableApiKey = Deno.env.get("LOVABLE_API_KEY")!;
  const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

  try {
    const { data: submission, error: subError } = await supabaseAdmin
      .from("submissions")
      .select("*")
      .eq("id", submissionId)
      .single();

    if (subError || !submission) throw new Error("Submission not found");

    const systemPrompt = `You are an expert code evaluator that analyzes student programming submissions.
You evaluate code based on semantic understanding and structural analysis WITHOUT executing it.

You must respond with a JSON object using this exact tool call format.

Evaluation criteria:
1. Semantic Score (0-10): How well the code logic matches the intended solution
2. Structural Score (0-10): Code structure quality (proper use of loops, conditions, functions, recursion)
3. Syntax Score (0-10): Code syntax correctness and style

For feedback, analyze these concepts:
- loops: Are loops used correctly?
- conditionals: Are conditions properly structured?
- recursion: Is recursion implemented correctly (if applicable)?
- arrays: Are data structures used properly?
- functions: Are functions well-defined and modular?
- error_handling: Is error handling present?

For each concept, provide:
- status: "correct", "partial", "missing", or "incorrect"
- message: A specific feedback message`;

    const userPrompt = `Evaluate this ${submission.language} code for the topic "${submission.topic || "general programming"}":

\`\`\`${submission.language}
${submission.code}
\`\`\`

Analyze the code semantically and structurally. Do NOT execute it.`;

    const aiResponse = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${lovableApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        tools: [
          {
            type: "function",
            function: {
              name: "submit_evaluation",
              description: "Submit the code evaluation results",
              parameters: {
                type: "object",
                properties: {
                  semantic_score: { type: "number", description: "Semantic understanding score 0-10" },
                  structural_score: { type: "number", description: "Structural quality score 0-10" },
                  syntax_score: { type: "number", description: "Syntax correctness score 0-10" },
                  concept_feedback: {
                    type: "object",
                    properties: {
                      loops: { type: "object", properties: { status: { type: "string", enum: ["correct", "partial", "missing", "incorrect"] }, message: { type: "string" } }, required: ["status", "message"] },
                      conditionals: { type: "object", properties: { status: { type: "string", enum: ["correct", "partial", "missing", "incorrect"] }, message: { type: "string" } }, required: ["status", "message"] },
                      recursion: { type: "object", properties: { status: { type: "string", enum: ["correct", "partial", "missing", "incorrect"] }, message: { type: "string" } }, required: ["status", "message"] },
                      arrays: { type: "object", properties: { status: { type: "string", enum: ["correct", "partial", "missing", "incorrect"] }, message: { type: "string" } }, required: ["status", "message"] },
                      functions: { type: "object", properties: { status: { type: "string", enum: ["correct", "partial", "missing", "incorrect"] }, message: { type: "string" } }, required: ["status", "message"] },
                      error_handling: { type: "object", properties: { status: { type: "string", enum: ["correct", "partial", "missing", "incorrect"] }, message: { type: "string" } }, required: ["status", "message"] },
                    },
                    required: ["loops", "conditionals", "recursion", "arrays", "functions", "error_handling"],
                  },
                  general_feedback: { type: "array", items: { type: "string" }, description: "List of general feedback messages" },
                },
                required: ["semantic_score", "structural_score", "syntax_score", "concept_feedback", "general_feedback"],
              },
            },
          },
        ],
        tool_choice: { type: "function", function: { name: "submit_evaluation" } },
      }),
    });

    if (!aiResponse.ok) {
      const status = aiResponse.status;
      throw new Error(`AI gateway error: ${status}`);
    }

    const aiData = await aiResponse.json();
    const toolCall = aiData.choices?.[0]?.message?.tool_calls?.[0];
    if (!toolCall) throw new Error("No evaluation returned from AI");

    const evaluation = JSON.parse(toolCall.function.arguments);
    const overall_score =
      0.5 * evaluation.semantic_score +
      0.3 * evaluation.structural_score +
      0.2 * evaluation.syntax_score;

    await supabaseAdmin.from("results").upsert({
      submission_id: submissionId,
      overall_score: Math.round(overall_score * 100) / 100,
      semantic_score: evaluation.semantic_score,
      structural_score: evaluation.structural_score,
      syntax_score: evaluation.syntax_score,
      feedback: evaluation.general_feedback,
      concept_feedback: evaluation.concept_feedback,
    }, { onConflict: "submission_id" });

    console.log(`Evaluation completed for submission ${submissionId}`);
  } catch (e) {
    console.error(`Evaluation failed for ${submissionId}:`, e);
    // Store a failed result so polling can detect it
    await createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)
      .from("results")
      .upsert({
        submission_id: submissionId,
        overall_score: -1,
        feedback: [e instanceof Error ? e.message : "Evaluation failed"],
      }, { onConflict: "submission_id" });
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const lovableApiKey = Deno.env.get("LOVABLE_API_KEY");

    if (!lovableApiKey) throw new Error("LOVABLE_API_KEY not configured");

    const supabaseUser = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader ?? "" } },
    });

    const { data: { user }, error: authError } = await supabaseUser.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { submission_id } = await req.json();
    if (!submission_id) throw new Error("submission_id required");

    // Start background processing - returns immediately
    EdgeRuntime.waitUntil(processEvaluation(submission_id));

    return new Response(
      JSON.stringify({ status: "processing", submission_id }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (e) {
    console.error("evaluate error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
