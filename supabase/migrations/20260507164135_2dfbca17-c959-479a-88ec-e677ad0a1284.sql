ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS batch_name text;
CREATE INDEX IF NOT EXISTS idx_submissions_batch_name ON public.submissions(batch_name);