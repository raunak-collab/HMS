-- 013  Users   (depends on employees)
--
-- This runs AFTER employees for a reason: the original users migration
-- referenced employees(employee_id) while being the only file in the
-- repository, so a fresh database could never be built from it.
CREATE TABLE IF NOT EXISTS users (
  user_id       SERIAL PRIMARY KEY,
  full_name     VARCHAR(100) NOT NULL,

  -- UNIQUE is not cosmetic: without it two rows could share an email and
  -- "find the user by email" becomes ambiguous during login.
  email         VARCHAR(100) NOT NULL UNIQUE,

  -- A bcrypt hash, always 60 characters. Named _hash, never _password, so
  -- nobody reading this schema thinks a plaintext password lives here.
  password_hash VARCHAR(255) NOT NULL,

  role          VARCHAR(20) NOT NULL DEFAULT 'Receptionist'
                CONSTRAINT users_role_check
                CHECK (role IN ('Admin','Manager','Receptionist',
                                'Housekeeping','Restaurant','Accountant')),
  employee_id   INTEGER REFERENCES employees(employee_id),

  -- Accounts are disabled, never deleted: their actions stay attributable.
  status        VARCHAR(20) NOT NULL DEFAULT 'Active'
                CONSTRAINT users_status_check
                CHECK (status IN ('Active','Disabled')),

  last_login_at TIMESTAMP,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Login searches LOWER(email); the UNIQUE index on email cannot serve that.
CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_users_role        ON users (role);

/**
 * The audit columns declared in 007 and 008 point here. They could not carry
 * their foreign keys at that point because `users` did not exist yet - a
 * circular dependency resolved the standard way: create the columns first,
 * attach the constraints once both sides exist.
 */
DO $$
BEGIN
  ALTER TABLE payments
    ADD CONSTRAINT payments_recorded_by_fkey
    FOREIGN KEY (recorded_by) REFERENCES users(user_id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE payments
    ADD CONSTRAINT payments_status_changed_by_fkey
    FOREIGN KEY (status_changed_by) REFERENCES users(user_id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE invoices
    ADD CONSTRAINT invoices_generated_by_fkey
    FOREIGN KEY (generated_by) REFERENCES users(user_id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
