import { pool } from "../config/db.js";
import {
  notFoundError,
  conflict,
} from "../middleware/error.js";

const PLAN_COLUMNS = `
  rate_plan_id,
  hotel_id,
  name,
  code,
  room_type,
  description,
  meal_plan,
  cancellation_type,
  cancellation_hours,
  base_rate,
  min_stay,
  max_stay,
  is_active,
  is_public,
  created_at,
  updated_at
`;


export async function listRatePlans(filters = {}, hotelId) {
  const {
    page = 1,
    limit = 20,
    search = "",
    room_type = null,
    is_active = null,
  } = filters;

  const offset = (page - 1) * limit;
  const searchTerm = search ? `%${search}%` : null;

  const [dataResult, countResult, summaryResult] = await Promise.all([
    pool.query(
      `SELECT ${PLAN_COLUMNS}
         FROM rate_plans
        WHERE hotel_id = $1
          AND ($2::text IS NULL OR room_type = $2)
          AND ($3::boolean IS NULL OR is_active = $3)
          AND (
            $4::text IS NULL
            OR name ILIKE $4
            OR code ILIKE $4
            OR room_type ILIKE $4
          )
        ORDER BY room_type, name, rate_plan_id
        LIMIT $5 OFFSET $6`,
      [hotelId, room_type, is_active, searchTerm, limit, offset]
    ),

    pool.query(
      `SELECT COUNT(*)::int AS total
         FROM rate_plans
        WHERE hotel_id = $1
          AND ($2::text IS NULL OR room_type = $2)
          AND ($3::boolean IS NULL OR is_active = $3)
          AND (
            $4::text IS NULL
            OR name ILIKE $4
            OR code ILIKE $4
            OR room_type ILIKE $4
          )`,
      [hotelId, room_type, is_active, searchTerm]
    ),

    pool.query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE is_active = TRUE)::int AS active,
         COUNT(*) FILTER (WHERE is_active = FALSE)::int AS inactive
       FROM rate_plans
       WHERE hotel_id = $1
         AND ($2::text IS NULL OR room_type = $2)
         AND (
           $3::text IS NULL
           OR name ILIKE $3
           OR code ILIKE $3
           OR room_type ILIKE $3
         )`,
      [hotelId, room_type, searchTerm]
    ),
  ]);

  const total = countResult.rows[0].total;
  const summary = summaryResult.rows[0];

  return {
    data: dataResult.rows,
    meta: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
    summary: {
      total: summary.total,
      active: summary.active,
      inactive: summary.inactive,
    },
  };
}


async function getFilteredTotal(hotelId, roomType, isActive, searchTerm) {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS total
       FROM rate_plans
      WHERE hotel_id = $1
        AND ($2::text IS NULL OR room_type = $2)
        AND ($3::boolean IS NULL OR is_active = $3)
        AND (
          $4::text IS NULL
          OR name ILIKE $4
          OR code ILIKE $4
          OR room_type ILIKE $4
        )`,
    [hotelId, roomType, isActive, searchTerm]
  );

  return Number(rows[0].total);
}


export async function getRatePlan(ratePlanId, hotelId) {
  const { rows } = await pool.query(
    `SELECT ${PLAN_COLUMNS}
       FROM rate_plans
      WHERE rate_plan_id = $1
        AND hotel_id = $2`,
    [ratePlanId, hotelId]
  );

  if (!rows.length) {
    throw notFoundError("Rate plan not found.");
  }

  return rows[0];
}

export async function createRatePlan(data, hotelId) {
  try {
    const { rows } = await pool.query(
      `INSERT INTO rate_plans (
        hotel_id,
        name,
        code,
        room_type,
        description,
        meal_plan,
        cancellation_type,
        cancellation_hours,
        base_rate,
        min_stay,
        max_stay
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      RETURNING ${PLAN_COLUMNS}`,
      [
        hotelId,
        data.name,
        data.code,
        data.room_type,
        data.description,
        data.meal_plan,
        data.cancellation_type,
        data.cancellation_hours,
        data.base_rate,
        data.min_stay,
        data.max_stay,
      ]
    );

    return rows[0];
  } catch (err) {
    if (err.constraint === "rate_plans_hotel_code_unique") {
      throw conflict("A rate plan with this code already exists.");
    }

    throw err;
  }
}

export async function updateRatePlan(ratePlanId, data, hotelId) {
  const fields = Object.keys(data);

  const allowed = new Set([
    "name",
    "code",
    "room_type",
    "description",
    "meal_plan",
    "cancellation_type",
    "cancellation_hours",
    "base_rate",
    "min_stay",
    "max_stay",
    "is_active",
    "is_public",
  ]);

  const updates = fields.filter((field) => allowed.has(field));

  if (!updates.length) {
    throw notFoundError("No valid rate plan fields were supplied.");
  }

  const values = [ratePlanId, hotelId];

  const assignments = updates.map((field) => {
    values.push(data[field]);
    return `${field} = $${values.length}`;
  });

  assignments.push("updated_at = CURRENT_TIMESTAMP");

  try {
    const { rows } = await pool.query(
      `UPDATE rate_plans
          SET ${assignments.join(", ")}
        WHERE rate_plan_id = $1
          AND hotel_id = $2
      RETURNING ${PLAN_COLUMNS}`,
      values
    );

    if (!rows.length) {
      throw notFoundError("Rate plan not found.");
    }

    return rows[0];
  } catch (err) {
    if (err.constraint === "rate_plans_hotel_code_unique") {
      throw conflict("A rate plan with this code already exists.");
    }

    throw err;
  }
}

export async function listDailyRates(
  ratePlanId,
  hotelId,
  { from, to }
) {
  await getRatePlan(ratePlanId, hotelId);

  const { rows } = await pool.query(
    `SELECT
       daily_rate_id,
       rate_plan_id,
       stay_date,
       rate
     FROM rate_plan_daily_rates
     WHERE hotel_id = $1
       AND rate_plan_id = $2
       AND stay_date BETWEEN $3::date AND $4::date
     ORDER BY stay_date`,
    [hotelId, ratePlanId, from, to]
  );

  return rows;
}

export async function saveDailyRates(
  ratePlanId,
  hotelId,
  rates
) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const plan = await client.query(
      `SELECT rate_plan_id
         FROM rate_plans
        WHERE rate_plan_id = $1
          AND hotel_id = $2
        FOR UPDATE`,
      [ratePlanId, hotelId]
    );

    if (!plan.rowCount) {
      throw notFoundError("Rate plan not found.");
    }

    const saved = [];

    for (const item of rates) {
      const { rows } = await client.query(
        `INSERT INTO rate_plan_daily_rates (
           hotel_id,
           rate_plan_id,
           stay_date,
           rate
         )
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (hotel_id, rate_plan_id, stay_date)
         DO UPDATE SET
           rate = EXCLUDED.rate,
           updated_at = CURRENT_TIMESTAMP
         RETURNING
           daily_rate_id,
           rate_plan_id,
           stay_date,
           rate`,
        [
          hotelId,
          ratePlanId,
          item.stay_date,
          item.rate,
        ]
      );

      saved.push(rows[0]);
    }

    await client.query("COMMIT");

    return saved;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}


export async function deleteDailyRate(
  ratePlanId,
  hotelId,
  stayDate
) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Verify the rate plan belongs to this hotel.
    const plan = await client.query(
      `SELECT rate_plan_id
         FROM rate_plans
        WHERE rate_plan_id = $1
          AND hotel_id = $2
        FOR UPDATE`,
      [ratePlanId, hotelId]
    );

    if (!plan.rowCount) {
      throw notFoundError("Rate plan not found.");
    }

    const { rowCount } = await client.query(
      `DELETE FROM rate_plan_daily_rates
        WHERE rate_plan_id = $1
          AND hotel_id = $2
          AND stay_date = $3::date`,
      [ratePlanId, hotelId, stayDate]
    );

    await client.query("COMMIT");

    return {
      deleted: rowCount > 0,
      rate_plan_id: Number(ratePlanId),
      stay_date: stayDate,
    };
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Daily rate deletion rollback failed:", rollbackError);
    }

    throw err;
  } finally {
    client.release();
  }
}
