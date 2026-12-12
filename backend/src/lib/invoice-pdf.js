import PDFDocument from "pdfkit";

const PAGE = {
  width: 595.28,
  height: 841.89,
  left: 42,
  right: 553,
  contentWidth: 511,
};

const COLORS = {
  primary: "#126B68",
  primaryDark: "#104E4B",
  ink: "#172033",
  muted: "#64748B",
  border: "#DCE4E9",
  soft: "#F3F7F7",
  white: "#FFFFFF",
  green: "#16794B",
  amber: "#A16207",
};

function inr(value) {
  const amount = Number(value ?? 0);

  return `INR ${amount.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function safeText(value, fallback = "—") {
  if (value == null || String(value).trim() === "") {
    return fallback;
  }

  return String(value).trim();
}

function invoiceNumber(number, id) {
  const value = number ?? id ?? "0000";
  return `INV-${String(value).padStart(4, "0")}`;
}

function formatDate(value) {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

function drawText(
  doc,
  value,
  x,
  y,
  width,
  options = {}
) {
  const {
    size = 9,
    font = "Helvetica",
    color = COLORS.ink,
    align = "left",
    maxHeight = 15,
  } = options;

  doc
    .font(font)
    .fontSize(size)
    .fillColor(color)
    .text(safeText(value), x, y, {
      width,
      height: maxHeight,
      lineBreak: false,
      ellipsis: true,
      align,
      characterSpacing: 0,
    });
}

function drawLine(doc, y, x1 = 42, x2 = 553) {
  doc
    .save()
    .moveTo(x1, y)
    .lineTo(x2, y)
    .lineWidth(0.7)
    .strokeColor(COLORS.border)
    .stroke()
    .restore();
}

function drawSectionTitle(doc, title, x, y) {
  drawText(doc, title.toUpperCase(), x, y, 250, {
    size: 8,
    font: "Helvetica-Bold",
    color: COLORS.primary,
    maxHeight: 12,
  });
}

function drawField(doc, label, value, x, y, width) {
  drawText(doc, label.toUpperCase(), x, y, width, {
    size: 7,
    color: COLORS.muted,
    maxHeight: 10,
  });

  drawText(doc, value, x, y + 13, width, {
    size: 9,
    font: "Helvetica-Bold",
    maxHeight: 13,
  });
}

function drawAmountRow(doc, label, amount, y, options = {}) {
  const {
    bold = false,
    color = COLORS.ink,
    size = 9,
  } = options;

  drawText(doc, label, 335, y, 125, {
    size,
    font: bold ? "Helvetica-Bold" : "Helvetica",
    color,
  });

  drawText(doc, inr(amount), 460, y, 93, {
    size,
    font: bold ? "Helvetica-Bold" : "Helvetica",
    color,
    align: "right",
  });
}

async function loadHotelLogo(url) {
  if (!url) return null;

  try {
    const parsed = new URL(url);

    if (
      parsed.protocol !== "https:" ||
      parsed.hostname !== "res.cloudinary.com"
    ) {
      return null;
    }

    const response = await fetch(parsed, {
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) return null;

    const contentType = response.headers.get("content-type") || "";

    if (!contentType.startsWith("image/")) return null;

    const buffer = Buffer.from(await response.arrayBuffer());

    if (buffer.length > 2 * 1024 * 1024) return null;

    return buffer;
  } catch {
    return null;
  }
}

function drawRoundedBox(doc, x, y, width, height, fill, stroke = null) {
  doc
    .save()
    .roundedRect(x, y, width, height, 8)
    .fillColor(fill)
    .fill();

  if (stroke) {
    doc
      .roundedRect(x, y, width, height, 8)
      .lineWidth(0.7)
      .strokeColor(stroke)
      .stroke();
  }

  doc.restore();
}

export async function createInvoicePdf(invoice, res) {
  // Historical seller details must always come from invoice snapshots.
  const hotelName = safeText(
    invoice.hotel_name_snapshot,
    "Hotel"
  );

  const address = safeText(invoice.hotel_address_snapshot, "");
  const phone = safeText(invoice.hotel_phone_snapshot, "");
  const gstin = safeText(invoice.hotel_gstin_snapshot, "");
  const state = safeText(invoice.hotel_state_snapshot, "");

  const logo = await loadHotelLogo(
    invoice.hotel_logo_url_snapshot
  );

  const number = invoiceNumber(
    invoice.display_invoice_number,
    invoice.invoice_id
  );

  const filename = `${number}.pdf`;

  const doc = new PDFDocument({
    size: "A4",
    layout: "portrait",
    margins: {
      top: 30,
      bottom: 30,
      left: 42,
      right: 42,
    },
    bufferPages: true,
    info: {
      Title: `Tax Invoice ${number}`,
      Author: hotelName,
      Subject: "Hotel Tax Invoice",
      Creator: "HMS Hotel Management System",
    },
  });

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${filename}"`
  );

  doc.pipe(res);

  // --------------------------------------------------
  // HEADER
  // --------------------------------------------------

  drawRoundedBox(
    doc,
    42,
    32,
    511,
    112,
    COLORS.soft
  );

  if (logo) {
    try {
      doc.image(logo, 54, 49, {
        fit: [64, 64],
        align: "center",
        valign: "center",
      });
    } catch {
      // Continue without an unsupported logo.
    }
  }

  const hotelX = logo ? 132 : 58;
  const hotelWidth = logo ? 300 : 455;

  drawText(doc, hotelName, hotelX, 48, hotelWidth, {
    size: 17,
    font: "Helvetica-Bold",
    color: COLORS.primaryDark,
    maxHeight: 22,
  });

  drawText(doc, address, hotelX, 73, hotelWidth, {
    size: 8,
    color: COLORS.muted,
    maxHeight: 13,
  });

  drawText(
    doc,
    phone ? `Phone: ${phone}` : "",
    hotelX,
    89,
    hotelWidth,
    { size: 8, color: COLORS.muted }
  );

  drawText(
    doc,
    gstin ? `GSTIN: ${gstin}` : "",
    hotelX,
    103,
    hotelWidth,
    { size: 8, color: COLORS.muted }
  );

  drawText(
    doc,
    state ? `State: ${state}` : "",
    hotelX,
    117,
    hotelWidth,
    { size: 8, color: COLORS.muted }
  );

  drawText(doc, "TAX INVOICE", 430, 48, 108, {
    size: 11,
    font: "Helvetica-Bold",
    color: COLORS.primary,
    align: "right",
  });

  // --------------------------------------------------
  // INVOICE META
  // --------------------------------------------------

  drawSectionTitle(doc, "Invoice details", 42, 163);

  drawField(doc, "Invoice number", number, 42, 185, 155);

  drawField(
    doc,
    "Invoice date",
    formatDate(invoice.generated_at),
    215,
    185,
    145
  );

  drawField(
    doc,
    "Booking reference",
    `BKG-${String(invoice.display_booking_number ?? invoice.booking_id).padStart(3, "0")}`,
    385,
    185,
    165
  );

  drawLine(doc, 224);

  // --------------------------------------------------
  // BILL TO
  // --------------------------------------------------

  drawSectionTitle(doc, "Bill to", 42, 243);

  drawField(
    doc,
    "Guest name",
    invoice.guest_name,
    42,
    264,
    235
  );

  drawField(
    doc,
    "Phone",
    invoice.guest_phone,
    310,
    264,
    240
  );

  drawField(
    doc,
    "Guest address",
    invoice.guest_address,
    42,
    308,
    500
  );

  drawLine(doc, 343);

  // --------------------------------------------------
  // STAY DETAILS
  // --------------------------------------------------

  drawSectionTitle(doc, "Stay details", 42, 362);

  drawField(
    doc,
    "Room",
    `${safeText(invoice.room_number)} · ${safeText(invoice.room_type)}`,
    42,
    383,
    145
  );

  drawField(
    doc,
    "Check-in",
    formatDate(invoice.check_in),
    215,
    383,
    140
  );

  drawField(
    doc,
    "Check-out",
    formatDate(invoice.check_out),
    385,
    383,
    150
  );

  drawField(
    doc,
    "Nights",
    invoice.nights,
    42,
    427,
    100
  );

  drawLine(doc, 462);

  // --------------------------------------------------
  // CHARGE TABLE
  // --------------------------------------------------

  drawSectionTitle(doc, "Itemised charges", 42, 481);

  drawRoundedBox(
    doc,
    42,
    502,
    511,
    25,
    COLORS.soft
  );

  drawText(doc, "DESCRIPTION", 54, 510, 300, {
    size: 7,
    font: "Helvetica-Bold",
    color: COLORS.muted,
  });

  drawText(doc, "AMOUNT", 440, 510, 100, {
    size: 7,
    font: "Helvetica-Bold",
    color: COLORS.muted,
    align: "right",
  });

  const items = [
    ["Room charges", invoice.room_charge],
    ["Food / Room service", invoice.food_charge],
    ["Additional charges", invoice.additional_charge],
  ];

  let rowY = 541;

  for (const [description, amount] of items) {
    drawText(doc, description, 54, rowY, 300, {
      size: 9,
    });

    drawText(doc, inr(amount), 440, rowY, 100, {
      size: 9,
      align: "right",
    });

    rowY += 25;
  }

  drawLine(doc, 620);

  // --------------------------------------------------
  // TOTALS
  // --------------------------------------------------

  drawAmountRow(doc, "Subtotal", invoice.subtotal, 634);

  drawAmountRow(
    doc,
    `GST (${invoice.gst_percent}%)`,
    invoice.gst,
    654
  );

  drawAmountRow(
    doc,
    "Discount",
    invoice.discount,
    674
  );

  drawRoundedBox(
    doc,
    42,
    700,
    511,
    47,
    COLORS.primaryDark
  );

  drawText(doc, "GRAND TOTAL", 57, 716, 200, {
    size: 12,
    font: "Helvetica-Bold",
    color: COLORS.white,
    maxHeight: 17,
  });

  drawText(
    doc,
    inr(invoice.grand_total),
    335,
    715,
    201,
    {
      size: 15,
      font: "Helvetica-Bold",
      color: COLORS.white,
      align: "right",
      maxHeight: 19,
    }
  );

  // --------------------------------------------------
  // PAYMENT SUMMARY
  // --------------------------------------------------

  drawSectionTitle(doc, "Payment summary", 42, 765);

  drawText(
    doc,
    `Paid: ${inr(invoice.paid)}`,
    42,
    785,
    165,
    {
      size: 8,
      font: "Helvetica-Bold",
      color: COLORS.green,
    }
  );

  drawText(
    doc,
    `Refunded: ${inr(invoice.refunded)}`,
    215,
    785,
    165,
    {
      size: 8,
      color: COLORS.amber,
    }
  );

  drawText(
    doc,
    `Balance: ${inr(invoice.balance)}`,
    385,
    785,
    165,
    {
      size: 8,
      font: "Helvetica-Bold",
      color: COLORS.ink,
      align: "right",
    }
  );

  // Footer is deliberately compact and stays on the same A4 page.
  drawLine(doc, 808);

  drawText(
    doc,
    "This invoice reflects the charges recorded when it was raised.",
    42,
    816,
    511,
    {
      size: 7,
      color: COLORS.muted,
      align: "center",
    }
  );

  // Verify that the generated document contains exactly one page.
  const pageRange = doc.bufferedPageRange();

  if (pageRange.count !== 1) {
    throw new Error(
      `Invoice PDF layout produced ${pageRange.count} pages; expected exactly 1.`
    );
  }

  doc.end();
}
