import express, { type Express } from "express";
import cors from "cors";
import createQuizzesRouter from "./routes/quizzes.routes";
import sessionsRouter from "./routes/sessions.routes";
import createPlayRouter from "./routes/play.routes";
import attemptsRouter from "./routes/attempts.routes";
import usersRouter from "./routes/users.routes";
import createAuthRouter from "./routes/auth.routes";
import notFound from "./middleware/notFound.middleware";
import errorHandler from "./middleware/error.middleware";

export default function createApp(): Express {
  const app = express();
  const origins = (
    process.env.CLIENT_URL ?? "http://localhost:3000,http://127.0.0.1:3000"
  )
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  app.use(
    cors({
      origin: origins,
      allowedHeaders: ["Content-Type", "Authorization"],
      methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
      credentials: false,
    }),
  );
  app.use(express.json({ limit: "200kb" }));
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.use("/api/auth", createAuthRouter());
  app.use("/api/users", usersRouter);
  app.use("/api/quizzes", createQuizzesRouter());
  app.use("/api/sessions", sessionsRouter);
  app.use("/api/play", createPlayRouter());
  app.use("/api/attempts", attemptsRouter);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
