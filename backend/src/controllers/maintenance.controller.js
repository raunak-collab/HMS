
import * as maintenance from "../services/maintenance.service.js";
import { idParam } from "../validators/common.js";
import {
  validateCreateMaintenance,
  validateListMaintenanceQuery,
  validateUpdateMaintenance,
  validateBulkUpdateMaintenance,
} from "../validators/maintenance.validator.js";

export async function list(req, res) {
  res.json(
    await maintenance.listMaintenance(
      validateListMaintenanceQuery(req.query),
      req.user.hotel_id
    )
  );
}

export async function getOne(req, res) {
  res.json(
    await maintenance.getTicket(
      idParam(req.params.id, "maintenance id"),
      req.user.hotel_id
    )
  );
}

export async function create(req, res) {
  const t = await maintenance.createTicket(
    validateCreateMaintenance(req.body),
    req.user.hotel_id
  );

  res.status(201).location(`/api/maintenance/${t.maintenance_id}`).json(t);
}

export async function update(req, res) {
  res.json(
    await maintenance.updateTicket(
      idParam(req.params.id, "maintenance id"),
      validateUpdateMaintenance(req.body),
      req.user.hotel_id
    )
  );
}

export async function bulkUpdate(req, res) {
  res.json(
    await maintenance.bulkUpdateTickets(
      validateBulkUpdateMaintenance(req.body),
      req.user.hotel_id
    )
  );
}

export async function remove(req, res) {
  await maintenance.deleteTicket(
    idParam(req.params.id, "maintenance id"),
    req.user.hotel_id
  );

  res.status(204).end();
}
