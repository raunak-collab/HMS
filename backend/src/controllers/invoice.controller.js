import * as invoices from "../services/invoice.service.js";
import { idParam } from "../validators/common.js";
import { validateGenerateInvoice } from "../validators/invoice.validator.js";
import { createInvoicePdf } from "../lib/invoice-pdf.js";

export async function list(req, res) {
  res.json(
    await invoices.listInvoices(
      req.query,
      req.user.hotel_id
    )
  );
}

export async function preview(req, res) {
  const id = idParam(req.params.bookingId, "booking id");

  res.json(
    await invoices.previewInvoice(
      id,
      validateGenerateInvoice(req.query),
      req.user.hotel_id
    )
  );
}

export async function downloadPdf(req, res) {
  const id = idParam(req.params.bookingId, "booking id");

  const invoice = await invoices.getInvoicePdfData(
    id,
    req.user.hotel_id
  );

  await createInvoicePdf(invoice, res);
}

export async function getByBooking(req, res) {
  res.json(
    await invoices.getInvoiceByBooking(
      idParam(req.params.bookingId, "booking id"),
      req.user.hotel_id
    )
  );
}

export async function generate(req, res) {
  const id = idParam(req.params.bookingId, "booking id");

  const invoice = await invoices.generateInvoice(
    id,
    validateGenerateInvoice(req.body),
    req.user,
    req.user.hotel_id
  );

  res
    .status(201)
    .location(`/api/invoices/${id}`)
    .json(invoice);
}
