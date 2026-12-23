import * as menu from "../services/menu.service.js";
import { idParam } from "../validators/common.js";
import {
  validateCreateCategory,
  validateUpdateCategory,
  validateCreateItem,
  validateUpdateItem,
  validateAvailability,
  validateActiveState,
  validateListCategoriesQuery,
  validateListItemsQuery,
} from "../validators/menu.validator.js";

// --- categories ---
export async function listCategories(req, res) {
  const query = validateListCategoriesQuery(req.query);
  res.json(await menu.listCategories(query, req.user.hotel_id));
}

export async function getCategory(req, res) {
  res.json(
    await menu.getCategory(
      idParam(req.params.id, "category id"),
      req.user.hotel_id
    )
  );
}

export async function createCategory(req, res) {
  const c = await menu.createCategory(
    validateCreateCategory(req.body),
    req.user.hotel_id
  );

  res.status(201).location(`/api/menu/categories/${c.category_id}`).json(c);
}

export async function updateCategory(req, res) {
  res.json(
    await menu.updateCategory(
      idParam(req.params.id, "category id"),
      validateUpdateCategory(req.body),
      req.user.hotel_id
    )
  );
}

export async function setCategoryStatus(req, res) {
  res.json(
    await menu.setCategoryActive(
      idParam(req.params.id, "category id"),
      validateActiveState(req.body),
      req.user.hotel_id
    )
  );
}

// --- items ---
export async function listItems(req, res) {
  const query = validateListItemsQuery(req.query);
  res.json(await menu.listItems(query, req.user.hotel_id));
}

export async function getItem(req, res) {
  res.json(
    await menu.getItem(
      idParam(req.params.id, "item id"),
      req.user.hotel_id
    )
  );
}

export async function createItem(req, res) {
  const item = await menu.createItem(
    validateCreateItem(req.body),
    req.user.hotel_id
  );

  res.status(201).location(`/api/menu/items/${item.menu_item_id}`).json(item);
}

export async function updateItem(req, res) {
  res.json(
    await menu.updateItem(
      idParam(req.params.id, "item id"),
      validateUpdateItem(req.body),
      req.user.hotel_id
    )
  );
}

export async function setItemAvailability(req, res) {
  res.json(
    await menu.setItemAvailability(
      idParam(req.params.id, "item id"),
      validateAvailability(req.body),
      req.user.hotel_id
    )
  );
}

export async function setItemStatus(req, res) {
  res.json(
    await menu.setItemActive(
      idParam(req.params.id, "item id"),
      validateActiveState(req.body),
      req.user.hotel_id
    )
  );
}
