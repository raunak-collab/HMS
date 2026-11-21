
/**
 * Reset an account's password from the command line.
 *
 *   npm run set-password admin@hotel.local
 *
 * WHY THIS EXISTS: `npm run seed` is idempotent - it SKIPS a user that already
 * exists. That is correct for a seed (running it twice must not change
 * anything), but it means editing SEED_ADMIN_PASSWORD and re-seeding does
 * nothing to an account that is already there. Without this script, a
 * forgotten admin password meant editing the database by hand.
 *
 * The password is typed at a prompt, never passed as an argument - an argument
 * ends up in shell history, in `ps` output, and in the terminal scrollback.
 */
import readline from "node:readline";
import bcrypt from "bcryptjs";
import "../src/config/env.js";
import { pool } from "../src/config/db.js";
import { BCRYPT_ROUNDS } from "../src/config/auth.js";

const email = process.argv[2]?.trim();

if (!email) {
  console.error(`
Usage: npm run set-password <email>

  npm run set-password admin@hotel.local

The password is asked for at a prompt, so it stays out of your shell history.
`);
  process.exit(1);
}

/**
 * Reading the password.
 *
 * Two paths, because this is used both ways:
 *
 *   INTERACTIVE (a terminal) - prompt twice, with the typing hidden.
 *   PIPED (a script, CI)     - read two lines from stdin. Still keeps the
 *                              password out of argv, where it would be visible
 *                              in `ps` and in shell history.
 *
 * The piped path exists because readline closes the moment a pipe reaches EOF,
 * so asking a second question on a closed interface throws - which is exactly
 * what the first version of this script did.
 */
const interactive = Boolean(process.stdin.isTTY);

async function readPiped() {
  const chunks = [];

  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }

  return chunks.join("").split(/\r?\n/);
}

function makePrompter() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  let muted = false;

  const write = rl._writeToOutput.bind(rl);

  rl._writeToOutput = (text) => {
    // While muted, do not echo anything typed by the user.
    if (muted) return;
    write(text);
  };

  return {
    ask: (question) =>
      new Promise((resolve) => {
        rl.question(question, (answer) => {
          muted = false;
          process.stdout.write("\n");
          resolve(answer);
        });

        muted = true;
      }),

    close: () => rl.close(),
  };
}

let prompter = null;

try {
  const { rows } = await pool.query(
    `SELECT user_id, full_name, email, role, status
       FROM users
      WHERE LOWER(email) = LOWER($1)`,
    [email]
  );

  if (!rows[0]) {
    const { rows: all } = await pool.query(
      `SELECT email, role
         FROM users
        ORDER BY role, email
        LIMIT 30`
    );

    console.error(`\nNo account with the email "${email}".`);

    console.error(
      all.length
        ? `\nAccounts on this database:\n${all.map((u) => `  ${u.email}  (${u.role})`).join("\n")}\n`
        : `\nThere are no accounts at all. Run: npm run seed\n`
    );

    process.exitCode = 1;
  } else {
    const user = rows[0];

    console.log(
      `\nResetting the password for ${user.full_name} <${user.email}> (${user.role}).`
    );

    if (user.status !== "Active") {
      console.log(
        `Note: this account is ${user.status}, so it still will not be able to sign in.`
      );
    }

    let password;
    let confirm;

    if (interactive) {
      prompter = makePrompter();

      password = await prompter.ask(
        "New password (at least 8 characters): "
      );

      confirm = await prompter.ask(
        "Type it again to confirm:             "
      );
    } else {
      const lines = await readPiped();

      password = lines[0] ?? "";

      // A single piped line is taken as both, so automation need not repeat it.
      confirm = lines[1] ?? password;
    }

    let failure = null;

    if (password.length < 8) {
      failure = "Too short - at least 8 characters.";
    }
    // bcrypt silently truncates at 72 bytes; rejecting beats a password where
    // only the first 72 bytes actually matter.
    else if (Buffer.byteLength(password, "utf8") > 72) {
      failure = "Too long - 72 UTF-8 bytes or fewer.";
    } else if (password !== confirm) {
      failure = "Those do not match.";
    }

    if (failure) {
      console.error(`\n${failure} Nothing was changed.\n`);
      process.exitCode = 1;
    } else {
      const password_hash = await bcrypt.hash(password, BCRYPT_ROUNDS);

      /**
       * token_version is bumped for the same reason a password change through
       * the API does it: every token signed with the old number stops working,
       * so a reset actually ends any session that was already open.
       */
      await pool.query(
        `UPDATE users
            SET password_hash = $2,
                password_changed_at = NOW(),
                token_version = token_version + 1
          WHERE user_id = $1`,
        [user.user_id, password_hash]
      );

      console.log(
        `\nDone. ${user.email} can sign in with the new password.`
      );

      console.log(
        `Any session that account already had open has been signed out.\n`
      );
    }
  }
} catch (err) {
  console.error(`\nFailed: ${err.message}\n`);
  process.exitCode = 1;
} finally {
  prompter?.close();
  await pool.end();
}
