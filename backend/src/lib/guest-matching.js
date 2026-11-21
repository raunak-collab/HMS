/**
 * §14  Finding a guest who is probably already in the system.
 *
 * THE DESIGN: one guest, many bookings. That only holds if the front desk
 * reaches the EXISTING record when a repeat visitor arrives. Today they type
 * the name again and a second record appears, and the guest's history silently
 * splits in two.
 *
 * WHAT THIS DELIBERATELY DOES NOT DO:
 *
 *   It does not merge. Merging two records that turn out to be different people
 *   is unrecoverable, and it moves someone's stays onto a stranger's account.
 *
 *   It does not make phone UNIQUE. Families share a number, companies book on
 *   one switchboard line, and a hard block would stop a real check-in at the
 *   desk at 11pm.
 *
 * It SURFACES candidates and lets a human decide - which is the only party
 * that can actually tell.
 *
 * Guest matching is scoped to one hotel. A hotel's guest records must never
 * appear as duplicate candidates for another hotel.
 */

/**
 * Not exported: these prepare the SEARCH TERMS, while the database normalises
 * the STORED values with regexp_replace and LOWER. Both halves have to agree,
 * and keeping the JavaScript half private makes it clear it is not a second
 * public definition of "same phone number" for anyone else to reuse.
 */

/** Digits only, so "+91 98765 43210" and "9876543210" compare equal. */
function normalisePhone(phone) {
  return String(phone ?? "").replace(/\D/g, "");
}

/** Case- and spacing-insensitive, for comparing names typed by two people. */
function normaliseName(name) {
  return String(name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Candidates, strongest signal first.
 *
 *   exact      - the same ID document. Two people do not share a passport
 *                number; this IS the same person.
 *   phone      - the last ten digits match. Strong, but families share numbers.
 *   email      - the same address. Strong, but shared family accounts exist.
 *   name       - the same name alone. Weak: there are many Rahul Sharmas.
 *
 * `confidence` travels with each row so the UI can say "almost certainly the
 * same person" rather than presenting four guesses as equals.
 */
export async function findPossibleDuplicates(
  client,
  { full_name, phone, email, id_number },
  { excludeId = null, hotelId } = {}
) {
  const digits = normalisePhone(phone);

  // Last ten digits: ignores +91 / 0 prefixes that vary by who typed it.
  const tail = digits.length >= 10 ? digits.slice(-10) : digits;

  const { rows } = await client.query(
    `SELECT g.guest_id, g.full_name, g.phone, g.email, g.address,
            g.id_type, g.id_number, g.created_at,
            (
              SELECT COUNT(*)::int
                FROM bookings b
               WHERE b.guest_id = g.guest_id
                 AND b.hotel_id = g.hotel_id
            ) AS booking_count,
            CASE
              WHEN $4::text IS NOT NULL AND g.id_number = $4 THEN 'exact'
              WHEN $2::text <> '' AND RIGHT(regexp_replace(g.phone, '\\D', '', 'g'), 10) = $2 THEN 'phone'
              WHEN $3::text IS NOT NULL AND LOWER(g.email) = LOWER($3) THEN 'email'
              ELSE 'name'
            END AS match_type
       FROM guests g
      WHERE g.hotel_id = $6
        AND ($5::int IS NULL OR g.guest_id <> $5)
        AND (
             ($4::text IS NOT NULL AND g.id_number = $4)
          OR ($2::text <> '' AND RIGHT(regexp_replace(g.phone, '\\D', '', 'g'), 10) = $2)
          OR ($3::text IS NOT NULL AND LOWER(g.email) = LOWER($3))
          OR (
            $1::text IS NOT NULL
            AND regexp_replace(LOWER(TRIM(g.full_name)), '\\s+', ' ', 'g') = $1
          )
        )
      ORDER BY
        CASE
          WHEN $4::text IS NOT NULL AND g.id_number = $4 THEN 0
          WHEN $2::text <> '' AND RIGHT(regexp_replace(g.phone, '\\D', '', 'g'), 10) = $2 THEN 1
          WHEN $3::text IS NOT NULL AND LOWER(g.email) = LOWER($3) THEN 2
          ELSE 3
        END,
        g.created_at DESC
      LIMIT 10`,
    [
      full_name ? normaliseName(full_name) : null,
      tail,
      email || null,
      id_number || null,
      excludeId,
      hotelId,
    ]
  );

  const CONFIDENCE = {
    exact: "certain",
    phone: "likely",
    email: "likely",
    name: "possible",
  };

  /**
   * EVERY signal a row matched on, not just the strongest. match_type is the
   * single best reason (it drives confidence and ordering); matched_on lets
   * the desk see "same ID AND same phone" instead of only the first one.
   */
  const wantedName = full_name ? normaliseName(full_name) : null;

  const matchedOn = (row) => {
    const on = [];

    if (id_number && row.id_number === id_number) on.push("id");

    if (
      tail &&
      normalisePhone(row.phone).slice(-10) === tail
    ) {
      on.push("phone");
    }

    if (
      email &&
      String(row.email ?? "").toLowerCase() === String(email).toLowerCase()
    ) {
      on.push("email");
    }

    if (wantedName && normaliseName(row.full_name) === wantedName) {
      on.push("name");
    }

    return on;
  };

  return rows.map((row) => ({
    ...row,
    confidence: CONFIDENCE[row.match_type],
    matched_on: matchedOn(row),
  }));
}

/**
 * The words for a match, shared by the API message and (mirrored) the UI:
 * "ID number", "phone number", or "ID number and phone number".
 */
const SIGNAL_WORDS = {
  id: "ID number",
  phone: "phone number",
  email: "email",
  name: "name",
};

export function describeMatch(candidate) {
  const on = (
    candidate.matched_on?.length
      ? candidate.matched_on
      : [candidate.match_type === "exact" ? "id" : candidate.match_type]
  ).filter((k) => k === "id" || k === "phone");

  return on.map((k) => SIGNAL_WORDS[k]).join(" and ");
}

/**
 * Which candidates are strong enough to stop and ask about?
 *
 * A shared NAME is not: refusing every second Rahul Sharma would make the desk
 * hate the system within a week, and a system people route around protects
 * nothing. A matching ID or phone number is worth ten seconds of a
 * receptionist's attention.
 */
export function blockingDuplicates(candidates) {
  return candidates.filter(
    (c) => c.match_type === "exact" || c.match_type === "phone"
  );
}
