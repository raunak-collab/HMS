import { Router } from "express";
import * as controller from "../controllers/maintenance.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();

/**
 * ANY member of staff can report a fault - a waiter who notices a broken lamp
 * should not have to find a manager. Only maintenance and management close a
 * ticket, because closing one puts the room back on sale.
 */
const anyStaff = requireRole("Manager", "Receptionist", "Housekeeping", "Restaurant", "Accountant");

router.get("/", anyStaff, controller.list);
router.post("/", anyStaff, controller.create);
router.get("/:id", anyStaff, controller.getOne);
router.put("/:id", requireRole("Manager", "Housekeeping"), controller.update);
router.post("/bulk-update", requireRole("Manager", "Housekeeping"), controller.bulkUpdate);
router.delete("/:id", requireRole("Manager"), controller.remove);
export default router;
