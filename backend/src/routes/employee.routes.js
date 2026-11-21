import { Router } from "express";
import * as controller from "../controllers/employee.controller.js";
import { requireRole } from "../middleware/auth.js";

/** Staff records are management-only. Salaries live on these rows. */
const router = Router();
const canManage = requireRole("Manager");

router.get("/", canManage, controller.list);
router.post("/", canManage, controller.create);
router.get("/:id", canManage, controller.getOne);
router.put("/:id", canManage, controller.update);
router.delete("/:id", requireRole(), controller.remove); // Admin only
export default router;
