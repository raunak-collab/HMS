import { Router } from "express";
import * as controller from "../controllers/guest.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();

/** Front desk owns guests. Admin passes every check without being listed. */
const canRead = requireRole("Manager", "Receptionist", "Accountant");
const canWrite = requireRole("Manager", "Receptionist");

// Literal path before "/:id", or it is read as an id.
router.get("/duplicates", canRead, controller.duplicates);

router.get("/", canRead, controller.list);
router.post("/", canWrite, controller.create);

/**
 * ORDER MATTERS. Express takes the first route that matches, so a literal
 * path must come before a parameter that would swallow it - "/search" placed
 * after "/:id" would be read as id = "search".
 */
router.get("/:id/history", canRead, controller.history);
router.get("/:id/overview", canRead, controller.overview);
router.get("/:id", canRead, controller.getOne);
router.put("/:id", canWrite, controller.update);
router.delete("/:id", requireRole("Manager"), controller.remove);

export default router;
