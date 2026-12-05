import { Router } from "express";
import rateLimit from "../middleware/rateLimit.middleware";
import * as controller from "../controllers/sessions.controller";
// No login here: guests play official quizzes. Each router gets its own limiter.
export default function createPlayRouter() {
  const router = Router();
  router.use(rateLimit(120));
  router.post("/guest/start", controller.guestStart);
  router.post("/guest/answer", controller.guestAnswer);
  return router;
}
