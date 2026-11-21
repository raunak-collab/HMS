-- 020  Housekeeping: a task in progress or finished has someone assigned
--      (depends on housekeeping, employees)
--
-- WHY THIS EXISTS. "A task cannot be InProgress or Completed with nobody
-- assigned" lived only in housekeeping.service.js. The API refused it, but the
-- TABLE accepted it: a plain INSERT or UPDATE - psql, a script, a future
-- service, anything that does not go through that one JavaScript function -
-- could still write status 'InProgress'/'Completed' with employee_id NULL.
-- A rule that only exists in a validator is not a rule (see test-schema.js).
--
-- Pending with no employee stays legal ON PURPOSE. Check-out and resolving a
-- maintenance ticket raise an unassigned Pending task automatically (nobody is
-- known yet), and the desk can raise one to be picked up later. The rule is
-- about starting and finishing, not about existing.
--
-- NOT VALID first, then VALIDATE only if the data allows it. Rows written
-- before the API fix may already break the rule, and validating on the spot
-- would make this migration FAIL on such a database. NOT VALID still enforces
-- the rule on every INSERT and every UPDATE from now on; it only skips the
-- one-off scan of rows that already exist. Those rows are left exactly as they
-- are - which cleaner did an old task cannot be invented here. To find them:
--
--   SELECT housekeeping_id, room_id, status FROM housekeeping
--    WHERE status IN ('InProgress', 'Completed') AND employee_id IS NULL;
--
-- assign each one (PUT /api/housekeeping/:id with an employee_id), then:
--
--   ALTER TABLE housekeeping VALIDATE CONSTRAINT housekeeping_assignee_check;
DO $$
BEGIN
  ALTER TABLE housekeeping ADD CONSTRAINT housekeeping_assignee_check
    CHECK (employee_id IS NOT NULL OR status NOT IN ('InProgress', 'Completed'))
    NOT VALID;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE housekeeping VALIDATE CONSTRAINT housekeeping_assignee_check;
EXCEPTION
  WHEN check_violation THEN
    RAISE NOTICE 'housekeeping_assignee_check is enforced for new writes but NOT VALIDATED: '
                 'some existing tasks are InProgress/Completed with no employee (see 020 header).';
END $$;
