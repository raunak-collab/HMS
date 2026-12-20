import { Router } from "express";
import * as controller from "../controllers/auth.controller.js";
import { requireAuth, requireRole, optionalAuth } from "../middleware/auth.js";
import { authLimiter } from "../middleware/security.js";

const router = Router();

/**
 * Public authentication routes.
 *
 * /login:
 * Uses the strict authentication limiter because it is the main
 * unauthenticated endpoint exposed to password-guessing attempts.
 *
 * /register:
 * Supports two flows through optionalAuth:
 * - Without a token: creates a new hotel and its first Admin account.
 * - With a valid token: creates a staff account inside the actor's hotel.
 *  
 * The registration service enforces the appropriate permissions and
 * tenant ownership for each flow.
 */

/**
 * Login is the only route using the strict authentication limiter.
 * The limiter counts failed login attempts, so normal successful sign-ins
 * do not lock out a busy front desk.
 */
router.post("/login", authLimiter, controller.login);

/**
 * optionalAuth allows a new hotel owner to register without an existing
 * account while still identifying authenticated actors for staff creation.
 *
 * General API rate limiting is applied by the application middleware.
 */
router.post("/register", optionalAuth, controller.register);

/** Everything below needs a valid token. */
router.get("/me", requireAuth, controller.me);
router.post("/change-password", requireAuth, controller.changePassword);

/** User administration. */
router.get("/users", requireAuth, requireRole("Manager"), controller.list);
router.get("/users/:id", requireAuth, requireRole("Manager"), controller.getOne);
router.put("/users/:id", requireAuth, requireRole(), controller.update); // Admin only

export default router;
