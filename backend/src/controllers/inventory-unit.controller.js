import * as units from "../services/inventory-unit.service.js";
import { str } from "../validators/common.js";

export async function list(req, res) {
  res.json(
    await units.listUnits(req.user.hotel_id)
  );
}

export async function create(req, res) {
  const unit_name = str(req.body.unit_name, "unit_name", { max: 20 });

  res.status(201).json(
    await units.createUnit(
      unit_name,
      req.user,
      req.user.hotel_id
    )
  );
}
