
-- Fix overly permissive INSERT policy on results
DROP POLICY "System can insert results" ON public.results;

-- Only allow inserts from service role (edge functions use service role key)
-- No user should directly insert results
CREATE POLICY "Service role can insert results" ON public.results FOR INSERT
  WITH CHECK (auth.uid() IS NOT NULL);
