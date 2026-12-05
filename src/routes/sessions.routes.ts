import { Router } from "express";
import { isAuthenticated } from "../middleware/auth.middleware";
import * as controller from "../controllers/sessions.controller";
const router = Router();
router.use(isAuthenticated);
router.post("/", controller.start);
router.post("/:id/answer", controller.answer);
export default router;
