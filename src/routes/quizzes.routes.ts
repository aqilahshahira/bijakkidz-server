import { Router } from "express";
import {
  isAuthenticated,
  optionalAuth,
  requireStaff,
} from "../middleware/auth.middleware";
import rateLimit from "../middleware/rateLimit.middleware";
import * as controller from "../controllers/quizzes.controller";

export default function createQuizzesRouter() {
  const router = Router();
  router.get("/public", controller.listPublic);
  router.get("/mine", isAuthenticated, requireStaff, controller.listMine);
  // Join codes are short, so guessing them is slowed down.
  router.get("/code/:code", rateLimit(30), isAuthenticated, controller.getByCode);
  router.get("/:id/results", isAuthenticated, requireStaff, controller.results);
  router.get("/:id", optionalAuth, controller.get);
  router.post("/", isAuthenticated, requireStaff, controller.create);
  router.put("/:id", isAuthenticated, requireStaff, controller.update);
  router.delete("/:id", isAuthenticated, requireStaff, controller.remove);
  return router;
}
