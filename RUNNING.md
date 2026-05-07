# Running CodeLogic Grader

A short guide for anyone who just received this project as a zip.

---

## 1. Prerequisites

Install **Node.js 18 or newer** (LTS is fine): https://nodejs.org

Verify the install in a terminal (PowerShell, Terminal, bash &mdash; whatever you have):

```bash
node --version    # must print v18.x or higher
npm --version
```

> Bun also works (`bun.lock` is committed). If you prefer it, swap `npm` for `bun` in every command below.

---

## 2. Unzip and open a terminal **inside** the project folder

After unzipping you should see this layout at the top level:

```
codelogic-grader-main/
├── src/                # React app source
├── supabase/           # database migrations + edge functions (cloud-deployed)
├── public/             # static assets (favicon, etc.)
├── index.html
├── package.json
├── vite.config.ts
├── .env                # Supabase project keys (already filled in)
└── ...
```

Open a terminal and `cd` into `codelogic-grader-main`.

---

## 3. Install dependencies

```bash
npm install
```

This pulls ~500 packages and takes ~30&ndash;60 seconds.

> If install errors out on Windows with EPERM/locked files, close any editors that have the folder open and retry.

---

## 4. Start the dev server

```bash
npm run dev
```

Vite will print something like:

```
  VITE v5.4.19  ready in 291 ms

  ➜  Local:   http://localhost:8080/
  ➜  Network: http://192.168.x.x:8080/
```

Open the **Local** URL in your browser. If port 8080 is already in use, Vite automatically picks 8081, 8082, etc. &mdash; just use whichever port it prints.

You should land on the **sign-in page**.

---

## 5. The `.env` file

The `.env` shipped with the project already contains:

```
VITE_SUPABASE_URL=...
VITE_SUPABASE_PUBLISHABLE_KEY=...
VITE_SUPABASE_PROJECT_ID=...
```

These point at a hosted Supabase project that already has the database, auth, and AI grading function deployed. **You do not need to set up your own backend &mdash; just running the frontend is enough.**

The publishable key is the public **anon** key &mdash; safe to ship in a zip. (The privileged `service_role` key is only stored on the Supabase side and is never in this repo.)

---

## 6. Use the app

1. Click **Sign Up**, create an account with any email + password (no email confirmation required by default).
2. After sign-up you land on `/submit` as a **student** (the default role).
3. Paste or upload code, pick the language, click **Evaluate Code**.
4. Wait a few seconds &mdash; the AI scores it and renders the breakdown gauges + concept feedback.
5. Visit `/history` to see past submissions.

### Becoming a faculty user

Faculty get extra routes: `/students`, `/analytics`, `/bulk-upload`.

Roles aren't promoted from inside the UI &mdash; an admin has to flip the row in the Supabase database:

1. Sign in to the Supabase dashboard for project `ukbgwdmkcdakxtoyqmdg` (the project owner has access).
2. Open the **Table Editor** &rarr; `user_roles`.
3. Find the row for the user (matched by `user_id`) and change `role` from `student` to `faculty`.
4. Sign out and back in &mdash; the sidebar now shows the faculty pages.

---

## 7. Useful scripts

| Command            | What it does                                 |
| ------------------ | -------------------------------------------- |
| `npm run dev`      | Start the dev server with HMR                |
| `npm run build`    | Production build to `dist/`                  |
| `npm run preview`  | Serve the production build locally           |
| `npm run lint`     | ESLint                                       |
| `npm test`         | Vitest unit tests                            |

---

## 8. Troubleshooting

- **Blank page / "Loading..." forever** &rarr; open DevTools console. The most common cause is the Supabase project being paused on a free tier. Sign in to the Supabase dashboard and resume it.
- **"AI gateway error: 401" or evaluation timeouts** &rarr; the cloud-side `LOVABLE_API_KEY` secret on the Supabase edge function has expired or is missing. The project owner needs to update it in Supabase &rarr; Edge Functions &rarr; Secrets.
- **Port already in use** &rarr; Vite auto-bumps to the next free port; just use the URL it prints.
- **"Module not found" on first run** &rarr; you skipped step 3. Run `npm install`.

---

## 9. What's actually running where

| Layer       | Where it runs                         | What it does                                    |
| ----------- | ------------------------------------- | ----------------------------------------------- |
| Frontend    | Your machine (`npm run dev`)          | React UI                                        |
| Auth        | Supabase Auth (cloud)                 | Email/password sign-in, JWT issuance            |
| Database    | Supabase Postgres (cloud)             | Stores submissions, results, roles, profiles    |
| Grading     | Supabase Edge Function (cloud, Deno)  | Calls an AI service to score code               |
| AI provider | Lovable AI Gateway &rarr; Gemini      | The actual model doing the scoring              |

So when you `npm run dev`, only the **frontend** runs locally &mdash; everything else is hosted.

See `ARCHITECTURE.md` for the full workflow and for instructions on swapping the AI provider with a fine-tuned CodeBERT model.
