-- DuoZen PostgreSQL Schema + Supabase Row-Level Security (RLS)
-- Apply in Supabase SQL Editor or via migration pipeline after Prisma schema creation.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Enable Row-Level Security on all user-facing tables
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE duo_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE game_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE game_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;

-- Helper function: maps Supabase JWT / session claim app.current_user_id or auth.uid() to UUID
CREATE OR REPLACE FUNCTION public.duozen_current_user_id() RETURNS uuid AS $$
  SELECT COALESCE(
    NULLIF(current_setting('app.current_user_id', true), '')::uuid,
    auth.uid()
  );
$$ LANGUAGE sql STABLE;

-- 1. users: users can only read/update their own row
DROP POLICY IF EXISTS users_select_own ON users;
CREATE POLICY users_select_own ON users
  FOR SELECT
  USING (id = public.duozen_current_user_id());

DROP POLICY IF EXISTS users_update_own ON users;
CREATE POLICY users_update_own ON users
  FOR UPDATE
  USING (id = public.duozen_current_user_id())
  WITH CHECK (id = public.duozen_current_user_id());

-- 2. duo_connections: only user1 or user2 can read/update
DROP POLICY IF EXISTS duo_connections_member_access ON duo_connections;
CREATE POLICY duo_connections_member_access ON duo_connections
  FOR ALL
  USING (
    user1_id = public.duozen_current_user_id()
    OR user2_id = public.duozen_current_user_id()
  )
  WITH CHECK (
    user1_id = public.duozen_current_user_id()
    OR user2_id = public.duozen_current_user_id()
  );

-- 3. invitations: creator can view own invites; any authenticated user can inspect unexpired invite by code via API
DROP POLICY IF EXISTS invitations_creator_access ON invitations;
CREATE POLICY invitations_creator_access ON invitations
  FOR SELECT
  USING (created_by = public.duozen_current_user_id() OR used_by = public.duozen_current_user_id());

-- 4. game_sessions: only duo members can access
DROP POLICY IF EXISTS game_sessions_duo_member_access ON game_sessions;
CREATE POLICY game_sessions_duo_member_access ON game_sessions
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM duo_connections d
      WHERE d.id = game_sessions.duo_id
        AND d.status = 'active'
        AND (d.user1_id = public.duozen_current_user_id() OR d.user2_id = public.duozen_current_user_id())
    )
  );

-- 5. game_answers: users can insert/read own answers, and read partner answers only once revealed or session completed
DROP POLICY IF EXISTS game_answers_duo_member_access ON game_answers;
CREATE POLICY game_answers_duo_member_access ON game_answers
  FOR SELECT
  USING (
    user_id = public.duozen_current_user_id()
    OR EXISTS (
      SELECT 1 FROM game_sessions gs
      JOIN duo_connections d ON d.id = gs.duo_id
      WHERE gs.id = game_answers.session_id
        AND d.status = 'active'
        AND (d.user1_id = public.duozen_current_user_id() OR d.user2_id = public.duozen_current_user_id())
        AND (
          gs.revealed = true
          OR gs.status = 'completed'
          OR (
            SELECT COUNT(*) FROM game_answers ga2
            WHERE ga2.session_id = game_answers.session_id
              AND ga2.question_id = game_answers.question_id
          ) >= 2
        )
    )
  );

DROP POLICY IF EXISTS game_answers_insert_own ON game_answers;
CREATE POLICY game_answers_insert_own ON game_answers
  FOR INSERT
  WITH CHECK (
    user_id = public.duozen_current_user_id()
    AND EXISTS (
      SELECT 1 FROM game_sessions gs
      JOIN duo_connections d ON d.id = gs.duo_id
      WHERE gs.id = game_answers.session_id
        AND d.status = 'active'
        AND (d.user1_id = public.duozen_current_user_id() OR d.user2_id = public.duozen_current_user_id())
    )
  );

-- 6. questions & daily_activities: readable by authenticated users
DROP POLICY IF EXISTS questions_read_all ON questions;
CREATE POLICY questions_read_all ON questions FOR SELECT USING (true);

DROP POLICY IF EXISTS daily_activities_read_all ON daily_activities;
CREATE POLICY daily_activities_read_all ON daily_activities FOR SELECT USING (true);

-- 7. audit_log: users can read only their own audit trail
DROP POLICY IF EXISTS audit_log_read_own ON audit_log;
CREATE POLICY audit_log_read_own ON audit_log
  FOR SELECT
  USING (user_id = public.duozen_current_user_id());

-- 8. refresh_tokens: only owner
DROP POLICY IF EXISTS refresh_tokens_own ON refresh_tokens;
CREATE POLICY refresh_tokens_own ON refresh_tokens
  FOR ALL
  USING (user_id = public.duozen_current_user_id());

-- 9. chat_messages: only active duo members can read/insert
DROP POLICY IF EXISTS chat_messages_duo_access ON chat_messages;
CREATE POLICY chat_messages_duo_access ON chat_messages
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM duo_connections d
      WHERE d.id = chat_messages.duo_id
        AND d.status = 'active'
        AND (d.user1_id = public.duozen_current_user_id() OR d.user2_id = public.duozen_current_user_id())
    )
  )
  WITH CHECK (
    sender_id = public.duozen_current_user_id()
    AND EXISTS (
      SELECT 1 FROM duo_connections d
      WHERE d.id = chat_messages.duo_id
        AND d.status = 'active'
        AND (d.user1_id = public.duozen_current_user_id() OR d.user2_id = public.duozen_current_user_id())
    )
  );
