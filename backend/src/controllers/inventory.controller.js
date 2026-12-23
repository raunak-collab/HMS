import * as inventory from "../services/inventory.service.js";
import { idParam } from "../validators/common.js";
import {
  validateCreateItem,
  validateUpdateItem,
  validateAdjust,
  validateListItemsQuery,
} from "../validators/inventory.validator.js";

export async function list(req, res) {
  res.json(
    await inventory.listItems(
      validateListItemsQuery(req.query),
      req.user.hotel_id
    )
  );
}

export async function low(req, res) {
  res.json(
    await inventory.lowStock(req.user.hotel_id)
  );
}

export async function getOne(req, res) {
  res.json(
    await inventory.getItem(
      idParam(req.params.id, "item id"),
      req.user.hotel_id
    )
  );
}

export async function create(req, res) {
  const item = await inventory.createItem(
    validateCreateItem(req.body),
    req.user,
    req.user.hotel_id
  );

  res
    .status(201)
    .location(`/api/inventory/${item.item_id}`)
    .json(item);
}

export async function update(req, res) {
  res.json(
    await inventory.updateItem(
      idParam(req.params.id, "item id"),
      validateUpdateItem(req.body),
      req.user.hotel_id
    )
  );
}

export async function adjust(req, res) {
  res.json(
    await inventory.adjustQuantity(
      idParam(req.params.id, "item id"),
      validateAdjust(req.body),
      req.user,
      req.user.hotel_id
    )
  );
}

/**
 * The audit trail: every change to this item, who made it and why.
 */
export async function history(req, res) {
  res.json(
    await inventory.movements(
      idParam(req.params.id, "item id"),
      req.query,
      req.user.hotel_id
    )
  );
}

export async function remove(req, res) {
  await inventory.deleteItem(
    idParam(req.params.id, "item id"),
    req.user.hotel_id
  );

  res.status(204).end();
}