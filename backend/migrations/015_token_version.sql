-- 015  Make it possible to sign existing sessions out
--
-- A JWT cannot be revoked. Once signed it is valid until it expires - up to
-- eight hours later - so changing a password did NOT log out whoever was
-- already holding a token. That is the main thing changing a password is meant
-- to achieve.
--
-- WHY A COUNTER AND NOT A TIMESTAMP. The obvious fix is to record when the
-- password changed and reject tokens issued before it. It does not work: a
-- JWT's `iat` claim is in whole SECONDS, so a token issued in the same second
-- as the change is indistinguishable from one issued just after it. The test
-- for it failed exactly that way.
--
-- A counter has no resolution problem. Every token carries the version it was
-- signed with; bump the column and every older token stops matching, instantly
-- and unambiguously. No token store, no blocklist, one integer.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;

-- Kept for the audit trail: the counter says tokens are stale, this says when
-- and why.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMP;
