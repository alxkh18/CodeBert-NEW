# Architecture &amp; CodeBERT Integration Guide

This document covers two things:

1. **Part A** &mdash; how the current code actually works end-to-end.
2. **Part B** &mdash; how to plug in your fine-tuned CodeBERT + regression-layer model in place of (or alongside) the current LLM-based grader.

---

# Part A &mdash; Current workflow

## 1. High-level layers

```
              +------------------+
              |   Browser (UI)   |   React + Vite + Tailwind + shadcn/ui
              +---------+--------+
                        | (HTTPS, JWT)
                        v
       +----------------+----------------+
       |   Supabase project (cloud)      |
       |                                 |
       |  Auth  -------+                 |
       |               |                 |
       |  Postgres  <--+                 |
       |   - profiles                    |
       |   - user_roles                  |
       |   - submissions                 |
       |   - results                     |
       |                                 |
       |  Edge Functions (Deno):         |
       |   - evaluate                    |
       |   - batch-evaluate              |
       +----------------+----------------+
                        | (HTTPS)
                        v
                +-------+--------+
                | AI gateway     |   Lovable AI Gateway -> Gemini
                | (LLM grader)   |
                +----------------+
```

Only the browser layer runs on your machine. Everything else is hosted in Supabase.

## 2. Folder map

| Path                                      | Role                                                            |
| ----------------------------------------- | --------------------------------------------------------------- |
| `index.html`                              | App shell, favicon, meta tags                                   |
| `src/main.tsx`                            | React entry, mounts `<App />`                                   |
| `src/App.tsx`                             | Router + auth-gated route table                                 |
| `src/hooks/useAuth.tsx`                   | Auth context: user, role, sign-in/up/out                        |
| `src/integrations/supabase/client.ts`     | Single shared Supabase client (uses `VITE_SUPABASE_*` env vars) |
| `src/integrations/supabase/types.ts`      | Generated DB types                                              |
| `src/pages/Auth.tsx`                      | Sign-in / sign-up form                                          |
| `src/pages/SubmitCode.tsx`                | Single-submission grading UI (drives the main flow)             |
| `src/pages/SubmissionHistory.tsx`         | Past submissions list                                           |
| `src/pages/Analytics.tsx`                 | Faculty-only stats                                              |
| `src/pages/BulkUpload.tsx`                | Faculty-only batch grading                                      |
| `src/components/`                         | Reusable UI (sidebar, gauges, feedback panel, shadcn/ui)        |
| `supabase/migrations/*.sql`               | DB schema + RLS policies                                        |
| `supabase/functions/evaluate/index.ts`    | Single-submission grader (the backend brain)                    |
| `supabase/functions/batch-evaluate/index.ts` | Faculty batch grader (parallel up to 20 per call)            |
| `.env`                                    | Frontend Supabase keys                                          |

## 3. Database schema (from `supabase/migrations/`)

```
auth.users  ----- (1:1) ----- profiles          { display_name, email, ... }
     |
     +-------- (1:n) -------- user_roles        { role: 'student' | 'faculty' }
     |
     +-------- (1:n) -------- submissions       { code, language, topic, filename, batch_name }
                                  |
                                  +-- (1:1) -- results
                                              {
                                                overall_score,        -- weighted, 0-10
                                                semantic_score,       -- 0-10
                                                structural_score,     -- 0-10
                                                syntax_score,         -- 0-10
                                                feedback,             -- string[]
                                                concept_feedback      -- { loops, conditionals, recursion, arrays, functions, error_handling }
                                              }
```

Row-Level Security:

- Students see **only their own** submissions and results.
- Faculty see **everything**.
- A trigger (`handle_new_user`) auto-creates a `profiles` row and a default `student` role on signup.

## 4. End-to-end submission flow

```
[Browser: SubmitCode.tsx]
   |
   |  1. user pastes code, picks language, clicks "Evaluate Code"
   |
   |  2. INSERT INTO submissions (code, language, topic, user_id) RETURNING id
   v
[Supabase Postgres]
   |
   |  3. supabase.functions.invoke("evaluate", { submission_id })
   v
[Edge Function: evaluate]
   |
   |  4. Verify JWT, look up the submission row
   |  5. Build system+user prompt, call AI gateway with a `submit_evaluation`
   |     tool-call schema (forces structured JSON output)
   |  6. Parse the tool call -> { semantic, structural, syntax, concept_feedback, general_feedback }
   |  7. Compute overall = 0.5*semantic + 0.3*structural + 0.2*syntax
   |  8. UPSERT into results table  (onConflict: submission_id)
   v
[Edge Function returns 200 { status: "processing" } immediately;
 step 4-8 run via EdgeRuntime.waitUntil(...)]
   |
   v
[Browser: SubmitCode.tsx]
   |
   |  9. pollForResult() -> SELECT * FROM results WHERE submission_id = ?
   |     every 2s, up to 30 times (60s window)
   | 10. When the row exists with overall_score != -1, render gauges + concept feedback
```

Key implementation detail: the edge function returns immediately and the heavy LLM call runs **in the background** via `EdgeRuntime.waitUntil(...)`. The browser polls the `results` table for the score. A failure stores `overall_score: -1` so polling can detect it.

The batch endpoint differs: it's **synchronous** (the response carries all results) and processes up to 20 submissions in parallel inside one edge-function invocation, to fit inside the 60 s timeout.

## 5. Score weighting

A single number is exposed as `overall_score`:

```
overall = 0.5 * semantic + 0.3 * structural + 0.2 * syntax
```

Defined in [supabase/functions/evaluate/index.ts:113-115](supabase/functions/evaluate/index.ts#L113-L115) and mirrored in batch-evaluate. If you change the weights, change them in **both** edge functions.

## 6. Concept feedback contract

Every result must include status + a one-line message for these six concepts (this shape is enforced by the AI tool-call schema):

```
loops, conditionals, recursion, arrays, functions, error_handling
```

`status` is one of: `correct | partial | missing | incorrect`. The frontend (`src/components/ConceptFeedback.tsx`) renders them as colored chips.

If you produce a result where any of those keys is missing, the UI will simply skip the row &mdash; it won't crash &mdash; but the experience degrades.

---

# Part B &mdash; Replacing the LLM with your fine-tuned CodeBERT + regression head

## 1. The hard constraint you need to know up front

**You cannot run CodeBERT inside the existing Supabase edge function.**

Edge functions execute in **Deno** &mdash; a JavaScript/TypeScript runtime with no PyTorch, no `transformers`, no Python. Your fine-tuned model is a PyTorch checkpoint sitting on top of `microsoft/codebert-base` with a regression head; that needs Python.

So the integration shape is unavoidable:

```
Browser
   |
   v
Supabase Edge Function (Deno) ---- HTTPS ----> Your Python model server
   |                                              (FastAPI / Flask / Modal /
   v                                               HF Inference Endpoint /
Postgres results                                   Replicate / RunPod / etc.)
```

The edge function becomes a thin proxy. Your real grader is the Python server.

> **Alternative:** skip the edge function entirely and have the browser call your Python server directly. This is fine for a class project / demo but loses RLS-enforced auth and exposes the model URL publicly. The proxy approach is the right default.

## 2. What does your model actually output?

Be honest about this before integrating &mdash; the rest of the work flows from it.

| If your regression head outputs ...        | Treatment                                                                                   |
| ------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **One scalar** (overall code-quality score) | Map it to `overall_score` directly. Set semantic / structural / syntax to the same value, or set them to `null` and update the UI to hide them. |
| **Three scalars** (semantic, structural, syntax) | Drop straight into the existing schema. **Recommended.** |
| **Per-concept regression** (six numbers, one per concept) | Bucket each into status (`>= 7 -> correct`, `>= 4 -> partial`, etc.) and synthesize a generic message; or pair with a small classifier. |

The current UI is built for the three-score + per-concept layout. The path of least resistance: train (or fine-tune the head) so it outputs **three scalars in [0, 10]**, and accept that **natural-language feedback** will need a separate source (rule-based, template, or kept-around LLM for that part only).

## 3. Recommended split: CodeBERT for **scores**, LLM for **feedback**

This is usually the cleanest production shape:

- CodeBERT + regression head &rarr; deterministic, cheap, fast numeric scores. These become `semantic_score`, `structural_score`, `syntax_score`.
- A small/cheap LLM (or rules) &rarr; produces the prose feedback and concept statuses.

You can do CodeBERT-only too &mdash; just decide what to put in `concept_feedback` and `feedback` (template strings keyed off thresholds work fine).

## 4. Step-by-step integration plan

### Step 4.1 &mdash; Wrap your model in a HTTP server

Create a small Python project somewhere outside this repo (say `codebert-grader-server/`):

```
codebert-grader-server/
├── server.py
├── requirements.txt
└── checkpoints/
    └── codebert_regression.pt        # your fine-tuned weights
```

`requirements.txt`:

```
fastapi
uvicorn[standard]
torch
transformers
pydantic
```

`server.py` (sketch &mdash; adapt to your actual model class):

```python
import os
import torch
import torch.nn as nn
from fastapi import FastAPI, HTTPException, Header
from pydantic import BaseModel
from transformers import AutoTokenizer, AutoModel

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
MAX_LEN = 512
SHARED_SECRET = os.environ["GRADER_SHARED_SECRET"]   # used to lock down the endpoint

# ---- model definition (adjust to match your fine-tuned architecture) -----
class CodeBertRegressor(nn.Module):
    def __init__(self, base_name: str = "microsoft/codebert-base", n_outputs: int = 3):
        super().__init__()
        self.encoder = AutoModel.from_pretrained(base_name)
        hidden = self.encoder.config.hidden_size
        self.head = nn.Sequential(
            nn.Linear(hidden, 256),
            nn.GELU(),
            nn.Dropout(0.1),
            nn.Linear(256, n_outputs),     # 3 scores: semantic, structural, syntax
        )

    def forward(self, input_ids, attention_mask):
        out = self.encoder(input_ids=input_ids, attention_mask=attention_mask)
        cls = out.last_hidden_state[:, 0, :]            # [CLS] pooling
        return self.head(cls)                           # (B, 3)

# ---- load once at startup ------------------------------------------------
tokenizer = AutoTokenizer.from_pretrained("microsoft/codebert-base")
model = CodeBertRegressor().to(DEVICE).eval()
state = torch.load("checkpoints/codebert_regression.pt", map_location=DEVICE)
model.load_state_dict(state)

# ---- API -----------------------------------------------------------------
app = FastAPI()

class GradeRequest(BaseModel):
    code: str
    language: str
    topic: str | None = None

class GradeResponse(BaseModel):
    semantic_score: float
    structural_score: float
    syntax_score: float

@app.post("/grade", response_model=GradeResponse)
def grade(req: GradeRequest, x_grader_secret: str = Header(default="")):
    if x_grader_secret != SHARED_SECRET:
        raise HTTPException(status_code=401, detail="bad secret")

    enc = tokenizer(
        req.code,
        truncation=True,
        max_length=MAX_LEN,
        padding="max_length",
        return_tensors="pt",
    ).to(DEVICE)

    with torch.no_grad():
        logits = model(enc["input_ids"], enc["attention_mask"])[0]   # (3,)

    # if your training target was already in [0, 10], drop the *10
    semantic, structural, syntax = (
        float(torch.clamp(logits[0], 0, 10)),
        float(torch.clamp(logits[1], 0, 10)),
        float(torch.clamp(logits[2], 0, 10)),
    )
    return GradeResponse(
        semantic_score=round(semantic, 2),
        structural_score=round(structural, 2),
        syntax_score=round(syntax, 2),
    )
```

Run locally:

```bash
pip install -r requirements.txt
GRADER_SHARED_SECRET="pick-a-long-random-string" uvicorn server:app --host 0.0.0.0 --port 8000
```

> **Important:** the model has to be reachable from Supabase's edge function workers, not just from your laptop. For development you can use [ngrok](https://ngrok.com) (`ngrok http 8000`) to get a public HTTPS URL. For real deployment use a real host (Modal, Replicate, Hugging Face Inference Endpoints, RunPod, Render, Railway, a small GPU VM, etc.).

### Step 4.2 &mdash; Add secrets to the Supabase edge function

In the Supabase dashboard &rarr; **Edge Functions** &rarr; **Secrets**, add:

| Name                  | Value                                          |
| --------------------- | ---------------------------------------------- |
| `CODEBERT_URL`        | e.g. `https://your-model.example.com/grade`    |
| `CODEBERT_SECRET`     | the same long random string from above        |

Keep `LOVABLE_API_KEY` if you still want LLM-generated feedback alongside CodeBERT scores.

### Step 4.3 &mdash; Modify `supabase/functions/evaluate/index.ts`

Replace the AI-gateway block with a call to your model. Below is a **drop-in** rewrite of the inner `try { ... }` body that uses CodeBERT for scores and (optionally) keeps the LLM for prose feedback.

```ts
// inside processEvaluation(), replace the existing AI-gateway fetch + parsing
const codebertUrl    = Deno.env.get("CODEBERT_URL")!;
const codebertSecret = Deno.env.get("CODEBERT_SECRET")!;

const scoreResp = await fetch(codebertUrl, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Grader-Secret": codebertSecret,
  },
  body: JSON.stringify({
    code: submission.code,
    language: submission.language,
    topic: submission.topic ?? null,
  }),
});

if (!scoreResp.ok) throw new Error(`CodeBERT server error: ${scoreResp.status}`);
const { semantic_score, structural_score, syntax_score } = await scoreResp.json();

// Optional: keep using the LLM ONLY for prose feedback + concept_feedback.
// If you want to drop the LLM entirely, derive these from the scores instead
// (see `synthesizeFeedback` below).
const { concept_feedback, general_feedback } = await synthesizeFeedback({
  code: submission.code,
  language: submission.language,
  semantic_score,
  structural_score,
  syntax_score,
});

const overall_score =
  0.5 * semantic_score +
  0.3 * structural_score +
  0.2 * syntax_score;

await supabaseAdmin.from("results").upsert({
  submission_id: submissionId,
  overall_score: Math.round(overall_score * 100) / 100,
  semantic_score,
  structural_score,
  syntax_score,
  feedback: general_feedback,
  concept_feedback,
}, { onConflict: "submission_id" });
```

A pure-rules `synthesizeFeedback` (no LLM dependency) for when you want to ship CodeBERT-only:

```ts
function statusFor(score: number) {
  if (score >= 8) return "correct";
  if (score >= 6) return "partial";
  if (score >= 3) return "incorrect";
  return "missing";
}

async function synthesizeFeedback({
  semantic_score, structural_score, syntax_score,
}: { semantic_score: number; structural_score: number; syntax_score: number; code: string; language: string; }) {
  // Keep the same six-key contract the UI expects.
  const concepts = ["loops", "conditionals", "recursion", "arrays", "functions", "error_handling"];

  // Without per-concept signals from the model, mirror the global structural
  // score into every concept. Replace this with real per-concept logic if/when
  // your model exposes it.
  const concept_feedback = Object.fromEntries(
    concepts.map((c) => [c, {
      status: statusFor(structural_score),
      message: `Auto-derived from structural score (${structural_score}/10).`,
    }])
  );

  const general_feedback = [
    `Semantic alignment: ${semantic_score}/10`,
    `Structural quality: ${structural_score}/10`,
    `Syntax cleanliness: ${syntax_score}/10`,
  ];

  return { concept_feedback, general_feedback };
}
```

Apply the same change to [supabase/functions/batch-evaluate/index.ts](supabase/functions/batch-evaluate/index.ts) if you want bulk grading to use CodeBERT too.

### Step 4.4 &mdash; Deploy the edge function

If you have the Supabase CLI:

```bash
supabase functions deploy evaluate
supabase functions deploy batch-evaluate
```

If not, the project owner can paste the file in the Supabase dashboard's edge-function editor and click Deploy.

### Step 4.5 &mdash; Smoke-test the full path

1. Sign in as a student.
2. Submit any code from `/submit`.
3. In a separate terminal, watch the edge-function logs (`supabase functions logs evaluate --tail`) and your Python server's stdout. You should see one request hit each, in sequence.
4. The browser should render scores within ~3&ndash;5 seconds (CPU) or ~1 second (GPU).

## 5. Things that are easy to get wrong

- **Tokenizer mismatch.** The tokenizer you use at inference must match exactly what you trained with (same `microsoft/codebert-base`, same special tokens, same max length). Ship the tokenizer config alongside the checkpoint.
- **Score range drift.** If you trained against `[0, 1]` but the UI expects `[0, 10]`, multiply at one boundary &mdash; not both. Pick a side and document it.
- **`max_length=512`.** CodeBERT can't see beyond 512 tokens. Long files will be truncated. For longer code you need chunking + aggregation, which is its own design problem.
- **Cold starts.** Loading CodeBERT into memory is ~500 MB and takes 5&ndash;15 seconds. Don't do it per request. Load at server startup; keep the process warm.
- **Concurrency.** Plain PyTorch on CPU is single-threaded per request. If you expect &gt; 1 concurrent grader, run multiple Uvicorn workers (`--workers 4`) or front it with a queue.
- **CORS.** Only matters if the **browser** talks directly to the Python server. If the edge function proxies, you don't need CORS on the Python side.
- **Auth on the model server.** Don't expose `/grade` publicly without a shared secret (or a JWT, or a private network). Otherwise anyone can run free inference on your GPU.
- **The `overall_score: -1` failure marker.** Keep the existing `catch` block that writes `-1` on failure. The browser polls for that exact value to show errors.

## 6. Hosting options compared

| Option                                | Pros                                                            | Cons                                                                  |
| ------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------- |
| Local + ngrok                         | Free, fast iteration                                            | Requires your laptop running; ngrok URL changes each session          |
| Hugging Face Inference Endpoints      | Simplest "production" path; auto-scaling; HTTPS out of the box  | Costs &gt; $0 even idle; less control                                 |
| Modal / Replicate                     | GPU on demand, scale to zero                                    | Cold-start latency on first request                                   |
| Render / Railway / Fly                | Cheap CPU hosting                                               | CPU inference is slow; not suitable if model is &gt; 1 GB             |
| Self-hosted GPU VM (Lambda Labs etc.) | Full control, fastest                                           | You manage updates, monitoring, autoscaling                           |
| HF Spaces (Gradio app)                | Free tier; quickest demo                                        | Not designed as a production API; may sleep                           |

For a class project &mdash; ngrok or HF Spaces are perfectly fine. For something that lives longer than a week, Modal or HF Inference Endpoints are the lowest-effort production options.

## 7. Sanity checklist before sharing the integration

- [ ] Python server returns 3 numbers in `[0, 10]` for a known-good code sample
- [ ] Same 3 numbers reproduce when you call the edge function directly (`curl`)
- [ ] The browser flow shows non-zero gauges
- [ ] Submitting bad / empty code still produces a result row (failure path works)
- [ ] `LOVABLE_API_KEY` removed from edge function code if you've fully cut over
- [ ] `CODEBERT_URL` / `CODEBERT_SECRET` set in Supabase secrets, not in repo
- [ ] Model server requires the shared secret &mdash; verified by hitting it without the header

---

## TL;DR

- The current grader is: **browser &rarr; Supabase &rarr; LLM via AI gateway**.
- CodeBERT is PyTorch, edge functions are Deno &mdash; so CodeBERT must live in its own **Python HTTP server** that the edge function calls.
- Aim your fine-tuned head at **three scalar outputs (semantic, structural, syntax) in [0, 10]** &mdash; that fits the UI cleanly.
- Keep the LLM around just for the prose `concept_feedback` + `general_feedback`, or replace those with template strings derived from the scores.
