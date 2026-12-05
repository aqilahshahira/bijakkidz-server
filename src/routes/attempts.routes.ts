import { Router } from "express";
import { isAuthenticated } from "../middleware/auth.middleware";
import * as controller from "../controllers/attempts.controller";
const router = Router();
router.use(isAuthenticated);
router.get("/mine", controller.listMine);
export default router;
