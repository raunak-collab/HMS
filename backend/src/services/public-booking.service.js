import { pool } from "../config/db.js";
import {
  notFoundError,
  badRequest,
  conflict,
} from "../middleware/error.js";
import { createReservationGroupWithClient } from "./booking.service.js";
/**
 * Returns a hotel only when its public booking engine is enabled.
 * All subsequent inventory and pricing queries are scoped to this hotel.
 */
async function getEnabledHotel(slug) {
  const { rows } = await pool.query(
    `SELECT
       hotel_id,
       hotel_name,
       slug,
       logo_url,
       theme_preset,
       primary_color,
       accent_color,
       hotel_address,
       hotel_phone,
       state,
       public_confirmation_mode,
       public_payment_mode,
       public_deposit_percent,
       public_booking_window_days,
       public_max_rooms_per_booking
     FROM hotels
     WHERE slug = $1
       AND public_booking_enabled = TRUE`,
    [slug]
  );

  if (!rows[0]) {
    throw notFoundError(
      "This hotel's public booking page is unavailable."
    );
  }

  return rows[0];
}

/**
 * Validate stay dates using the database business date.
 *
 * Date arithmetic is performed by PostgreSQL to avoid UTC date
 * mismatches caused by JavaScript's toISOString().
 */
async function validateStay(checkIn, checkOut, bookingWindowDays) {
  if (
    typeof checkIn !== "string" ||
    typeof checkOut !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(checkIn) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(checkOut)
  ) {
    throw badRequest("Invalid stay dates.");
  }

  const { rows } = await pool.query(
    `SELECT
       CURRENT_DATE::text AS today,
       (CURRENT_DATE + $1::integer)::text AS maximum_date,
       ($3::date - $2::date)::integer AS nights`,
    [bookingWindowDays, checkIn, checkOut]
  );

  const result = rows[0];
  const nights = Number(result.nights);

  if (nights <= 0) {
    throw badRequest("Check-out must be after check-in.");
  }

  if (checkIn < result.today) {
    throw badRequest("Check-in cannot be in the past.");
  }

  if (nights > 365) {
    throw badRequest("A stay cannot exceed 365 nights.");
  }

  if (checkIn > result.maximum_date) {
    throw badRequest(
      "The selected dates are outside the booking window."
    );
  }

  return nights;
}

export async function getPublicHotel(slug) {
  const hotel = await getEnabledHotel(slug);

  return {
    hotel: {
      hotel_name: hotel.hotel_name,
      slug: hotel.slug,
      logo_url: hotel.logo_url,
      theme_preset: hotel.theme_preset,
      primary_color: hotel.primary_color,
      accent_color: hotel.accent_color,
      hotel_address: hotel.hotel_address,
      hotel_phone: hotel.hotel_phone,
      state: hotel.state,
    },

    booking_policy: {
      confirmation_mode: hotel.public_confirmation_mode,
      payment_mode: hotel.public_payment_mode,

      deposit_percent:
        hotel.public_payment_mode === "Deposit"
          ? hotel.public_deposit_percent
          : null,

      booking_window_days: hotel.public_booking_window_days,
      max_rooms_per_booking: hotel.public_max_rooms_per_booking,
    },
  };
}

/**
 * Returns public room-type availability and public rate plans.
 *
 * Physical room IDs and room numbers are never exposed.
 *
 * Capacity is calculated using the actual N largest eligible rooms
 * for each room type, where N is the requested room count.
 *
 * This endpoint is advisory only. Final allocation must happen
 * transactionally with the existing booking exclusion constraint.
 */
export async function getPublicAvailability(slug, filters) {
  const hotel = await getEnabledHotel(slug);

  const {
    check_in,
    check_out,
    adults,
    children,
    rooms,
  } = filters;

  const nights = await validateStay(
    check_in,
    check_out,
    hotel.public_booking_window_days
  );

  if (rooms > hotel.public_max_rooms_per_booking) {
    throw badRequest(
      `You can book a maximum of ${hotel.public_max_rooms_per_booking} rooms at a time.`
    );
  }

  if (adults < rooms) {
    throw badRequest(
      "At least one adult is required for each requested room."
    );
  }

  const totalGuests = adults + children;

  /**
   * First identify rooms that are eligible for the requested dates.
   *
   * Maintenance/Cleaning room statuses are excluded.
   * Open and InProgress maintenance tickets are excluded.
   * Overlapping non-cancelled bookings are excluded.
   *
   * Reserved/Occupied statuses are not treated as permanent
   * date-based blockers. The booking interval is the source of
   * truth for whether a room is occupied during this stay.
   */
  const { rows: availability } = await pool.query(
    `WITH room_totals AS (
       SELECT
         room_type,
         COUNT(*)::integer AS total_rooms
       FROM rooms
       WHERE hotel_id = $1
       GROUP BY room_type
     ),

     eligible_rooms AS (
       SELECT
         r.room_id,
         r.room_type,
         r.capacity
       FROM rooms r
       WHERE r.hotel_id = $1
         AND r.status NOT IN ('Maintenance', 'Cleaning')

         AND NOT EXISTS (
           SELECT 1
           FROM maintenance m
           WHERE m.room_id = r.room_id
             AND m.hotel_id = r.hotel_id
             AND m.status IN ('Open', 'InProgress')
         )

         AND NOT EXISTS (
           SELECT 1
           FROM bookings b
           WHERE b.room_id = r.room_id
             AND b.hotel_id = r.hotel_id
             AND b.booking_status <> 'Cancelled'
             AND b.check_in < $3::date
             AND COALESCE(b.released_on, b.check_out) > $2::date
         )
     ),

     ranked_rooms AS (
       SELECT
         room_id,
         room_type,
         capacity,

         ROW_NUMBER() OVER (
           PARTITION BY room_type
           ORDER BY capacity DESC, room_id
         ) AS capacity_rank

       FROM eligible_rooms
     ),

    
  inventory AS (
    SELECT
    room_type,
    COUNT(*)::integer AS available_rooms,
    MAX(capacity)::integer AS maximum_capacity,

    COALESCE(
      SUM(capacity) FILTER (
        WHERE capacity_rank <= $4
      ),
      0
    )::integer AS capacity_for_requested_rooms,

    COALESCE(
      ARRAY_AGG(capacity ORDER BY capacity DESC)
        FILTER (WHERE capacity_rank <= $4),
      ARRAY[]::integer[]
    )::integer[] AS room_capacities

    FROM ranked_rooms
    GROUP BY room_type
  )
    
      
SELECT
  totals.room_type,
  totals.total_rooms,

  COALESCE(
    inventory.available_rooms, 0
  )::integer AS available_rooms,

  COALESCE(
    inventory.maximum_capacity, 0
  )::integer AS maximum_capacity,

  COALESCE(
    inventory.capacity_for_requested_rooms, 0
  )::integer AS capacity_for_requested_rooms,

  COALESCE(
    inventory.room_capacities,
    ARRAY[]::integer[]
  )::integer[] AS room_capacities

FROM room_totals totals

LEFT JOIN inventory
  ON inventory.room_type = totals.room_type

ORDER BY totals.room_type`,
    [hotel.hotel_id, check_in, check_out, rooms]
  );

  /**
   * Only active and explicitly published rate plans are returned.
   *
   * Each night's override is used when available.
   * Otherwise the rate plan's base_rate is used.
   *
   * Prices remain decimal strings to avoid JavaScript float
   * precision problems.
   */
  const { rows: ratePlans } = await pool.query(
    `SELECT
       rp.rate_plan_id,
       rp.name,
       rp.code,
       rp.room_type,
       rp.description,
       rp.meal_plan,
       rp.cancellation_type,
       rp.cancellation_hours,
       rp.base_rate,
       rp.min_stay,
       rp.max_stay,

       pricing.room_total,
       pricing.nightly_rates

     FROM rate_plans rp

     CROSS JOIN LATERAL (
       SELECT
         SUM(
           COALESCE(d.rate, rp.base_rate)
         )::numeric(14, 2) AS room_total,

         JSON_AGG(
           JSON_BUILD_OBJECT(
             'stay_date', daily.stay_date,
             'rate', COALESCE(d.rate, rp.base_rate)::text
           )
           ORDER BY daily.stay_date
         ) AS nightly_rates

       FROM (
         SELECT
           gs.stay_date::date AS stay_date

         FROM GENERATE_SERIES(
           $2::date::timestamp,
           ($3::date - 1)::timestamp,
           INTERVAL '1 day'
         ) AS gs(stay_date)
       ) daily

       LEFT JOIN rate_plan_daily_rates d
         ON d.hotel_id = rp.hotel_id
        AND d.rate_plan_id = rp.rate_plan_id
        AND d.stay_date = daily.stay_date

     ) pricing

     WHERE rp.hotel_id = $1
       AND rp.is_active = TRUE
       AND rp.is_public = TRUE
       AND rp.min_stay <= $4
       AND (
         rp.max_stay IS NULL
         OR rp.max_stay >= $4
       )
       AND pricing.room_total IS NOT NULL

     ORDER BY rp.room_type, rp.base_rate`,
    [hotel.hotel_id, check_in, check_out, nights]
  );

  /**
   * A room type is returned only when:
   * 1. At least the requested number of rooms is available.
   * 2. The requested guests fit into the N largest eligible rooms.
   * 3. At least one valid public rate plan exists.
   */
  const availableTypes = availability
    .filter((item) => {
      return (
        Number(item.available_rooms) >= rooms &&
        Number(item.capacity_for_requested_rooms) >= totalGuests
      );
    })
    .map((item) => {
      const matchingPlans = ratePlans
        .filter((plan) => plan.room_type === item.room_type)
        .map((plan) => ({
          ...plan,
          base_rate: String(plan.base_rate),
          room_total: String(plan.room_total),
          nightly_rates: plan.nightly_rates,
        }));

      return {
        room_type: item.room_type,
        total_rooms: Number(item.total_rooms),
        available_rooms: Number(item.available_rooms),
        maximum_capacity: Number(item.maximum_capacity),
        capacity_for_requested_rooms: Number(
          item.capacity_for_requested_rooms
        ),
        rate_plans: matchingPlans,
        room_capacities: (item.room_capacities || []).map(Number)
      };
    })
    .filter((item) => item.rate_plans.length > 0);

  return {
    stay: {
      check_in,
      check_out,
      nights,
      adults,
      children,
      rooms,
      total_guests: totalGuests,
    },

    room_types: availableTypes,
  };
}



/**
 * Public reservation creation.
 *
 * Guest + reservation group + individual room bookings are committed
 * in one transaction. Room IDs are selected internally and never
 * returned to the public customer.
 */
export async function createPublicReservation(slug, data) {
  console.log("[PUBLIC CREATE SERVICE]", {
    roomsIsArray: Array.isArray(data?.rooms),
    roomsCount: data?.rooms?.length,
  });
  const hotel = await getEnabledHotel(slug);

  const nights = await validateStay(
    data.check_in,
    data.check_out,
    hotel.public_booking_window_days
  );

  if (data.rooms.length > hotel.public_max_rooms_per_booking) {
    throw badRequest(
      `You can book a maximum of ${hotel.public_max_rooms_per_booking} rooms.`
    );
  }

  if (data.rooms.reduce((sum, room) => sum + room.adults, 0) < data.rooms.length) {
    throw badRequest("At least one adult is required in each room.");
  }

  // Do not create fake Pending or Paid bookings.
  if (hotel.public_confirmation_mode !== "Instant") {
    throw badRequest(
      "Manual confirmation is not available yet. Please contact the hotel."
    );
  }

  if (hotel.public_payment_mode !== "None") {
    throw badRequest(
      "Online payment is not configured yet. Please contact the hotel."
    );
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Recheck public access and policy inside the transaction.
    const { rows: currentHotels } = await client.query(
      `SELECT hotel_id,
              public_confirmation_mode,
              public_payment_mode,
              public_max_rooms_per_booking,
              public_booking_window_days
         FROM hotels
        WHERE hotel_id = $1
          AND slug = $2
          AND public_booking_enabled = TRUE
        FOR SHARE`,
      [hotel.hotel_id, slug]
    );

    const currentHotel = currentHotels[0];

    if (!currentHotel) {
      throw notFoundError("This hotel's public booking page is unavailable.");
    }

    if (
      currentHotel.public_confirmation_mode !== "Instant" ||
      currentHotel.public_payment_mode !== "None"
    ) {
      throw badRequest(
        "This hotel's current public booking settings do not support direct confirmation."
      );
    }

    if (data.rooms.length > currentHotel.public_max_rooms_per_booking) {
      throw badRequest("The requested room count exceeds the hotel limit.");
    }

    // Allocate one physical room for each requested room type.
    // SKIP LOCKED prevents concurrent requests from selecting the same
    // room row while another transaction is allocating it.
    const allocatedRoomIds = [];
    const allocatedRooms = [];

    // Allocate rooms with the highest guest count first.
    // This avoids consuming a larger-capacity room unnecessarily.
    const roomsForAllocation = data.rooms
      .map((room, originalIndex) => ({
        ...room,
        _originalIndex: originalIndex,
      }))
      .sort((a, b) => {
        const guestsA = Number(a.adults) + Number(a.children);
        const guestsB = Number(b.adults) + Number(b.children);

        return guestsB - guestsA;
      });

    for (const requestedRoom of roomsForAllocation) {
      const totalGuests =
        Number(requestedRoom.adults) +
        Number(requestedRoom.children);

      const { rows: availableRooms } = await client.query(
        `SELECT r.room_id, r.room_type, r.capacity
           FROM rooms r
          WHERE r.hotel_id = $1
            AND r.room_type = $2
            AND r.capacity >= $3
            AND r.status NOT IN ('Maintenance', 'Cleaning')

            AND NOT (r.room_id = ANY($4::int[]))

            AND NOT EXISTS (
              SELECT 1
                FROM maintenance m
               WHERE m.room_id = r.room_id
                 AND m.hotel_id = r.hotel_id
                 AND m.status IN ('Open', 'InProgress')
            )

            AND NOT EXISTS (
              SELECT 1
                FROM bookings b
               WHERE b.room_id = r.room_id
                 AND b.hotel_id = r.hotel_id
                 AND b.booking_status <> 'Cancelled'
                 AND b.check_in < $6::date
                 AND COALESCE(b.released_on, b.check_out) > $5::date
            )

          ORDER BY r.capacity ASC, r.room_id
          LIMIT 1
          FOR UPDATE OF r SKIP LOCKED`,
        [
          hotel.hotel_id,
          requestedRoom.room_type,
          totalGuests,
          allocatedRoomIds,
          data.check_in,
          data.check_out,
        ]
      );

      if (!availableRooms[0]) {
        throw conflict(
          `No available ${requestedRoom.room_type} room can accommodate the requested guests for these dates.`
        );
      }

      const room = availableRooms[0];

      allocatedRoomIds.push(room.room_id);

      allocatedRooms.push({
        ...requestedRoom,
        room_id: room.room_id,
      });
    }

    const cleanAllocatedRooms = allocatedRooms.map(
      ({ _originalIndex, ...room }) => room
    );

    console.log("[PUBLIC CLEAN ALLOCATION RESULT]", {
      allocatedRooms: allocatedRooms.length,
      cleanAllocatedRooms: cleanAllocatedRooms.length,
    });
    // Public booking creates a new guest record.
    // It does not force-merge a phone-number match with another guest.
    const { rows: guestRows } = await client.query(
      `INSERT INTO guests
         (hotel_id, full_name, phone, email, address, id_type, id_number)
       VALUES ($1, $2, $3, $4, $5, NULL, NULL)
       RETURNING guest_id`,
      [
        hotel.hotel_id,
        data.guest.full_name,
        data.guest.phone,
        data.guest.email,
        data.guest.address,
      ]
    );

    const guestId = guestRows[0].guest_id;

    console.log("[PUBLIC ALLOCATION RESULT]", {
      requestedRooms: data.rooms.length,
      allocatedRooms: allocatedRooms.length,
      allocatedRoomIds: allocatedRoomIds.length,
    });

    const group = await createReservationGroupWithClient(
      client,
      {
        guest_id: guestId,
        check_in: data.check_in,
        check_out: data.check_out,
        source: "Website",
        rooms: cleanAllocatedRooms,
      },
      hotel.hotel_id,
      null,
      { requirePublicRatePlans: true }
    );

    // Calculate the total in PostgreSQL NUMERIC, not JS floating point.
    const { rows: totals } = await client.query(
      `SELECT
         COALESCE(
           SUM((rate_plan_snapshot->>'room_total')::numeric),
           0
         )::text AS total_room_amount
       FROM bookings
       WHERE hotel_id = $1
         AND reservation_group_id = $2`,
      [hotel.hotel_id, group.reservation_group_id]
    );

    await client.query("COMMIT");

    // Do not expose guest IDs, room IDs or internal booking IDs.
    return {
      reservation_reference: group.group_reference,
      check_in: data.check_in,
      check_out: data.check_out,
      nights,
      room_count: group.room_count,
      booking_status: "Confirmed",
      source: "Website",
      total_room_amount: totals[0].total_room_amount,
      currency: "hotel_default"
    };
  } catch (err) {
    await client.query("ROLLBACK");

    // Existing exclusion constraint remains the final concurrency guard.
    if (err.code === "23P01") {
      throw conflict(
        "Room availability changed while completing your reservation. Please search again."
      );
    }

    throw err;
  } finally {
    client.release();
  }
}


/**
 * Retrieve a public reservation using its reference and
 * the phone number registered during booking.
 *
 * All queries are scoped to the enabled hotel.
 * Internal database IDs are never returned.
 */
function maskPhone(phone = "") {
  const digits = String(phone).replace(/\D/g, "");

  if (digits.length < 7) return "*******";

  return `${digits.slice(0, 2)}${"*".repeat(digits.length - 4)}${digits.slice(-2)}`;
}

export async function lookupPublicReservation(slug, data) {
  const hotel = await getEnabledHotel(slug);

  const { rows: groups } = await pool.query(
    `SELECT
       rg.reservation_group_id,
       rg.group_reference,
       rg.check_in::text,
       rg.check_out::text,
       rg.source,
       rg.guest_id,
       g.full_name,
       g.phone
     FROM reservation_groups rg
     JOIN guests g
       ON g.guest_id = rg.guest_id
      AND g.hotel_id = rg.hotel_id
     WHERE rg.hotel_id = $1
      AND rg.source = 'Website'
       AND UPPER(rg.group_reference) = UPPER($2)
       AND regexp_replace(g.phone, '[^0-9]', '', 'g')
           = regexp_replace($3, '[^0-9]', '', 'g')
     LIMIT 1`,
    [
      hotel.hotel_id,
      data.reservation_reference,
      data.phone,
    ]
  );

  const group = groups[0];

  if (!group) {
    throw notFoundError(
      "Reservation not found. Please check your reference and phone number."
    );
  }

  const { rows: rooms } = await pool.query(
    `SELECT
       r.room_type,
       b.booking_status,
       b.rate_plan_snapshot,
       b.pricing_override_snapshot,

       COALESCE(
         NULLIF(
           b.pricing_override_snapshot->>'final_room_total',
           ''
         )::numeric,
         NULLIF(
           b.rate_plan_snapshot->>'room_total',
           ''
         )::numeric,
         0
       )::text AS room_total

     FROM bookings b

     JOIN rooms r
       ON r.room_id = b.room_id
      AND r.hotel_id = b.hotel_id

     WHERE b.hotel_id = $1
       AND b.reservation_group_id = $2

     ORDER BY b.booking_id`,
    [hotel.hotel_id, group.reservation_group_id]
  );

  if (!rooms.length) {
    throw notFoundError("Reservation details are unavailable.");
  }

  const { rows: totals } = await pool.query(
    `SELECT
       COALESCE(
         SUM(
           COALESCE(
             NULLIF(
               b.pricing_override_snapshot->>'final_room_total',
               ''
             )::numeric,
             NULLIF(
               b.rate_plan_snapshot->>'room_total',
               ''
             )::numeric,
             0
           )
         ),
         0
       )::text AS total_room_amount

     FROM bookings b
     WHERE b.hotel_id = $1
       AND b.reservation_group_id = $2`,
    [hotel.hotel_id, group.reservation_group_id]
  );

  return {
    reservation_reference: group.group_reference,
    booking_status: rooms.every(
      (room) => room.booking_status === "Cancelled"
    )
      ? "Cancelled"
      : rooms.some((room) => room.booking_status === "CheckedIn")
        ? "CheckedIn"
        : rooms.every((room) => room.booking_status === "CheckedOut" || room.booking_status === "Cancelled")
          ? "CheckedOut"
          : "Confirmed",

    guest: {
      full_name: group.full_name,
      phone: maskPhone(group.phone),
    },

    check_in: group.check_in,
    check_out: group.check_out,
    source: group.source,
    room_count: rooms.length,

    rooms: rooms.map((room) => {
      const snapshot = room.rate_plan_snapshot || {};

      return {
        room_type: room.room_type,
        booking_status: room.booking_status,
        rate_plan_name: snapshot.name || null,
        meal_plan: snapshot.meal_plan || null,
        cancellation_type: snapshot.cancellation_type || null,
        room_total: room.room_total,
      };
    }),

    total_room_amount: totals[0].total_room_amount,
    currency: "hotel_default",
  };
}


/**
 * Cancel a Website reservation group.
 * Separate from Front Desk cancellation.
 */
export async function cancelPublicReservation(slug, data) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Existing customers can cancel even if the hotel disables
    // its public booking engine after their reservation.
    const { rows: hotelRows } = await client.query(
      `SELECT hotel_id
         FROM hotels
        WHERE slug = $1`,
      [slug]
    );

    const hotel = hotelRows[0];

    if (!hotel) {
      throw notFoundError(
        "Reservation not found. Please check your details."
      );
    }

    // Lock reservation group to prevent duplicate cancellation.
    const { rows: groupRows } = await client.query(
      `SELECT
         rg.reservation_group_id,
         rg.group_reference,
         rg.check_in::text AS check_in,
         rg.check_out::text AS check_out,
         rg.source
       FROM reservation_groups rg
       JOIN guests g
         ON g.guest_id = rg.guest_id
        AND g.hotel_id = rg.hotel_id
       WHERE rg.hotel_id = $1
         AND rg.source = 'Website'
         AND UPPER(rg.group_reference) = UPPER($2)
         AND regexp_replace(g.phone, '[^0-9]', '', 'g')
             = regexp_replace($3, '[^0-9]', '', 'g')
       FOR UPDATE OF rg`,
      [hotel.hotel_id, data.reservation_reference, data.phone]
    );

    const group = groupRows[0];

    if (!group) {
      throw notFoundError(
        "Reservation not found. Please check your reference and phone number."
      );
    }

    // Online cancellation is not allowed on or after check-in date.
    const { rows: dateRows } = await client.query(
      `SELECT CURRENT_DATE < $1::date AS is_future_stay`,
      [group.check_in]
    );

    if (!dateRows[0].is_future_stay) {
      throw conflict(
        "This reservation has reached its check-in date and cannot be cancelled online. Please contact the hotel."
      );
    }

    // Lock every child booking in the group.
    const { rows: bookings } = await client.query(
      `SELECT
         b.booking_id,
         b.room_id,
         b.booking_status,
         b.check_in::text AS check_in,
         b.rate_plan_snapshot,
         b.pricing_override_snapshot,
         (
           LOCALTIMESTAMP <
           (b.check_in::timestamp - make_interval(
             hours => COALESCE(
               NULLIF(
                 b.rate_plan_snapshot->>'cancellation_hours',
                 ''
               )::integer,
               -1
             )
           ))
         ) AS before_cancellation_deadline
       FROM bookings b
       WHERE b.hotel_id = $1
         AND b.reservation_group_id = $2
       ORDER BY b.booking_id
       FOR UPDATE OF b`,
      [hotel.hotel_id, group.reservation_group_id]
    );

    if (!bookings.length) {
      throw notFoundError("Reservation details are unavailable.");
    }

    if (
      bookings.some(
        (booking) => booking.booking_status !== "Confirmed"
      )
    ) {
      throw conflict(
        "Only reservations that are still Confirmed can be cancelled online. Please contact the hotel for assistance."
      );
    }

    // Always use the policy saved at booking time.
    // Never use today's rate-plan configuration for old bookings.
    let refundEligible = true;

    for (const booking of bookings) {
      const snapshot = booking.rate_plan_snapshot || {};
      const policy = snapshot.cancellation_type;

      if (
        !policy ||
        !Number.isInteger(Number(snapshot.cancellation_hours))
      ) {
        throw conflict(
          "The cancellation policy for this reservation needs hotel review. Please contact the hotel."
        );
      }

      if (policy === "NonRefundable") {
        refundEligible = false;
        continue;
      }

      if (!["Flexible", "Moderate", "Strict"].includes(policy)) {
        throw conflict(
          "The cancellation policy for this reservation needs hotel review. Please contact the hotel."
        );
      }

      if (!booking.before_cancellation_deadline) {
        throw conflict(
          "The free-cancellation deadline has passed. Please contact the hotel for assistance."
        );
      }
    }

    const bookingIds = bookings.map(
      (booking) => booking.booking_id
    );

    // Never fake a refund or delete financial history.
    // Payment/invoice cases are handled by hotel staff.
    const { rows: financialRows } = await client.query(
      `SELECT
         EXISTS (
           SELECT 1
           FROM payments
           WHERE booking_id = ANY($1::int[])
         ) AS has_payments,
         EXISTS (
           SELECT 1
           FROM invoices
           WHERE booking_id = ANY($1::int[])
         ) AS has_invoices`,
      [bookingIds]
    );

    if (
      financialRows[0].has_payments ||
      financialRows[0].has_invoices
    ) {
      throw conflict(
        "This reservation has payment or invoice records. Please contact the hotel to complete cancellation and any applicable refund."
      );
    }

    // Cancel all child bookings atomically.
    await client.query(
      `UPDATE bookings
          SET booking_status = 'Cancelled'
        WHERE hotel_id = $1
          AND reservation_group_id = $2
          AND booking_status = 'Confirmed'`,
      [hotel.hotel_id, group.reservation_group_id]
    );

    // Release reserved rooms using the existing Front Desk rule.
    for (const booking of bookings) {
      await client.query(
        `UPDATE rooms
            SET status = 'Available'
          WHERE room_id = $1
            AND hotel_id = $3
            AND status = 'Reserved'
            AND NOT EXISTS (
              SELECT 1
                FROM bookings
               WHERE room_id = $1
                 AND hotel_id = $3
                 AND booking_id <> $2
                 AND check_in = CURRENT_DATE
                 AND booking_status = 'Confirmed'
            )`,
        [
          booking.room_id,
          booking.booking_id,
          hotel.hotel_id,
        ]
      );
    }

    // Cancellation audit trail.
    await client.query(
      `UPDATE reservation_groups
          SET cancelled_at = CURRENT_TIMESTAMP,
              cancellation_source = 'Website',
              cancellation_reason = $3,
              cancellation_refund_eligible = $4,
              updated_at = CURRENT_TIMESTAMP
        WHERE hotel_id = $1
          AND reservation_group_id = $2`,
      [
        hotel.hotel_id,
        group.reservation_group_id,
        data.reason,
        refundEligible,
      ]
    );

    await client.query("COMMIT");

    return {
      reservation_reference: group.group_reference,
      booking_status: "Cancelled",
      check_in: group.check_in,
      check_out: group.check_out,
      room_count: bookings.length,
      cancellation_source: "Website",
      refund_eligible: refundEligible,
      refund_status: "Not processed online",
    };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
