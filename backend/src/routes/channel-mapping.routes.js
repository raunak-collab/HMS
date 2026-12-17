import { Router } from "express";
import * as controller from "../controllers/channel-mapping.controller.js";
import { requireRole } from "../middleware/auth.js";

const router = Router();
const canManageChannels = requireRole("Manager");

router.get("/:provider/room-mappings", canManageChannels, controller.listRoomMappings);
router.post("/:provider/room-mappings", canManageChannels, controller.createRoomMapping);
router.put("/:provider/room-mappings/:mappingId", canManageChannels, controller.updateRoomMapping);
router.delete("/:provider/room-mappings/:mappingId", canManageChannels, controller.deleteRoomMapping);

export default router;