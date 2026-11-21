import { Router } from "express";
import * as controller from "../controllers/menu.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();

/**
 * WHO MAY DO WHAT.
 *
 * Reading the menu is broad - the front desk and accounts need to see prices,
 * and Admin passes everything without being listed. But MANAGING the menu is
 * deliberately narrow: only the Restaurant staff who own it, plus Manager.
 *
 * Note who is NOT here: Receptionist and Housekeeping can read the menu but
 * cannot change a price, because being able to create a booking or a cleaning
 * task is no reason to be able to reprice the kitchen. Frontend hiding is not
 * authorization; this is.
 */
const canRead = requireRole("Manager", "Restaurant", "Receptionist", "Accountant");
const canManage = requireRole("Manager", "Restaurant");

// Categories
router.get("/categories", canRead, controller.listCategories);
router.post("/categories", canManage, controller.createCategory);
router.get("/categories/:id", canRead, controller.getCategory);
router.put("/categories/:id", canManage, controller.updateCategory);
router.patch("/categories/:id/status", canManage, controller.setCategoryStatus);

// Items
router.get("/items", canRead, controller.listItems);
router.post("/items", canManage, controller.createItem);
router.get("/items/:id", canRead, controller.getItem);
router.put("/items/:id", canManage, controller.updateItem);
router.patch("/items/:id/availability", canManage, controller.setItemAvailability);
router.patch("/items/:id/status", canManage, controller.setItemStatus);

export default router;
