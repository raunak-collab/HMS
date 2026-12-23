import * as food from "../services/food.service.js";
import { idParam } from "../validators/common.js";
import {
  validateCreateOrder,
  validateOrderStatus,
  validateOrderListQuery,
} from "../validators/food.validator.js";

export async function list(req, res) {
  res.json(await food.listOrders(validateOrderListQuery(req.query), req.user.hotel_id));
}

export async function getOne(req, res) {
  res.json(
    await food.getOrder(
      idParam(req.params.id, "order id"),
      req.user.hotel_id
    )
  );
}

export async function create(req, res) {
  const order = await food.createOrder(
    validateCreateOrder(req.body),
    req.user.hotel_id
  );

  res
    .status(201)
    .location(`/api/food-orders/${order.order_id}`)
    .json(order);
}

export async function setStatus(req, res) {
  res.json(
    await food.setOrderStatus(
      idParam(req.params.id, "order id"),
      validateOrderStatus(req.body),
      req.user.hotel_id
    )
  );
}
