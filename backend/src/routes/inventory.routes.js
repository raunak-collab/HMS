import { Router } from "express";
import * as controller from "../controllers/inventory.controller.js";
import * as unitController from "../controllers/inventory-unit.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();
const canRead = requireRole("Manager", "Housekeeping", "Restaurant", "Accountant");
const canWrite = requireRole("Manager", "Housekeeping");

router.get("/low-stock", canRead, controller.low);   // before /:id
/** Custom units are a Manager/Admin decision - the same bar as any other
 *  item-catalogue change (item_name, room_type, and so on). */
router.get("/units", canRead, unitController.list);           // before /:id
router.post("/units", requireRole("Manager"), unitController.create);
router.get("/", canRead, controller.list);
router.post("/", canWrite, controller.create);

router.get("/:id/movements", canRead, controller.history);
router.get("/:id", canRead, controller.getOne);
router.put("/:id", canWrite, controller.update);

/** The people who consume the stock are the people who record the movement. */
router.patch("/:id/adjust", requireRole("Manager", "Housekeeping", "Restaurant"), controller.adjust);
router.delete("/:id", requireRole("Manager"), controller.remove);
export default router;
