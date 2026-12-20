-- 035 Platform Admins
-- Separate identities for HMS SaaS-level administration.
-- No public registration: accounts are provisioned by trusted operators.

CREATE TABLE platform_admins (
  platform_admin_id BIGSERIAL PRIMARY KEY,

  full_name VARCHAR(100) NOT NULL,
  email VARCHAR(100) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,

  status VARCHAR(20) NOT NULL DEFAULT 'Active'
    CHECK (status IN ('Active', 'Disabled')),

  token_version INTEGER NOT NULL DEFAULT 0
    CHECK (token_version >= 0),

  last_login_at TIMESTAMP,
  password_changed_at TIMESTAMP,

  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Platform login uses case-insensitive email lookup.
CREATE UNIQUE INDEX platform_admins_email_lower_unique
  ON platform_admins (LOWER(email));

CREATE INDEX idx_platform_admins_status
  ON platform_admins (status);