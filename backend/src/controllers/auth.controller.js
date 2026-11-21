
import * as auth from "../services/auth.service.js";
import { idParam } from "../validators/common.js";
import {
  validateHotelRegister,
  validateRegister,
  validateLogin,
  validateChangePassword,
  validateUpdateUser,
} from "../validators/auth.validator.js";

/**
 * Registration has two distinct flows:
 *
 * 1. Public request (no token):
 *    Creates a new hotel and its first Admin account.
 *
 * 2. Authenticated request:
 *    Creates a staff account inside the actor's hotel.
 *
 * The service is responsible for enforcing permissions and tenant ownership.
 */
export async function register(req, res) {
  if (!req.user) {
    const result = await auth.registerHotel(validateHotelRegister(req.body));
    return res.status(201).json(result);
  }

  const user = await auth.register(validateRegister(req.body), {
    actor: req.user,
  });

  res.status(201).json(user);
}

export async function login(req, res) {
  res.json(await auth.login(validateLogin(req.body)));
}


export async function me(req, res) {
  res.json(await auth.me(req.user.user_id));
}

export async function changePassword(req, res) {
  res.json(
    await auth.changePassword(
      req.user.user_id,
      validateChangePassword(req.body)
    )
  );
}

export async function list(req, res) {
  res.json(await auth.listUsers(req.query, req.user.hotel_id));
}

export async function getOne(req, res) {
  res.json(
    await auth.getUser(
      idParam(req.params.id, "user id"),
      req.user.hotel_id
    )
  );
}

export async function update(req, res) {
  res.json(
    await auth.updateUser(
      idParam(req.params.id, "user id"),
      validateUpdateUser(req.body),
      req.user
    )
  );
}
