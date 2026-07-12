-- PSN sync config table
-- Run in Supabase SQL Editor BEFORE deploying the psn-sync edge function

CREATE TABLE IF NOT EXISTS psn_config (
  user_id          text        PRIMARY KEY,
  access_token     text        NOT NULL DEFAULT '',
  refresh_token    text        NOT NULL DEFAULT '',
  token_expires_at timestamptz,
  updated_at       timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE psn_config ENABLE ROW LEVEL SECURITY;

-- Allow users to see if their own config exists (access_token is not returned by default
-- because the client only ever selects 'user_id, updated_at' — the full columns are
-- only read by the edge function via the service role key).
DROP POLICY IF EXISTS "psn_config_select_own" ON psn_config;
CREATE POLICY "psn_config_select_own" ON psn_config
  FOR SELECT USING ((auth.jwt() ->> 'sub') = user_id);

-- INSERT / UPDATE / DELETE are only done by the edge function via service role.
-- No direct client policies needed for those operations.
