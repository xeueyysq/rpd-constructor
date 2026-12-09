import express from "express";
import { readFileSync } from "node:fs";
import type { NextFunction, Request, Response } from "express";

import { pool } from "./config/db.ts";
import { networkAccess } from "./config/internalAccess.ts";
import routes from "./app/routes/routes.ts";
const app = express();
app.set("trust proxy", networkAccess.trustedProxies);
import cors from "cors";

import cookieParser from "cookie-parser";
import Fingerprint from "./app/middleware/fingerprint.ts";
import AuthRootRouter from "./app/routes/Auth.ts";
import TokenService from "./app/services/Token.ts";
import { ErrorUtils } from "./app/utils/Errors.ts";
import feedbackRouter from "./app/routes/feedback.ts";
import { feedbackDiagnostics, markFeedbackFailure } from "./app/middleware/feedbackDiagnostics.ts";
import { startFeedbackWorker } from "./app/services/feedbackWorker.ts";

const { PORT, CLIENT_URL, API_URL, ALLOWED_ORIGINS } = process.env;
const packageData: unknown = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
if (!packageData || typeof packageData !== "object" || !("version" in packageData) || typeof packageData.version !== "string") {
  throw new Error("Не найдена версия сервера в package.json");
}
const version = packageData.version;

app.use(feedbackDiagnostics(version));
app.use(cookieParser());

const allowedOrigins = [
  "http://localhost:5173",
  "http://localhost:8000",
  "http://localhost:8080",
  "http://localhost",
  "http://localhost:80",
  "http://localhost:5432",
  CLIENT_URL,
  API_URL,
  ...(ALLOWED_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean),
];

// CORS Middleware
app.use(
  cors({
    origin: function (origin, callback) {
      if (!origin) return callback(null, true); // Разрешаем запросы без origin (например, с Postman)
      if (allowedOrigins.includes(origin)) {
        callback(null, origin);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
    credentials: true,
    exposedHeaders: ["Content-Disposition", "X-Request-ID"],
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Requested-With",
      "Accept",
      "Origin",
      "X-Request-ID",
    ],
  })
);

app.use("/api", feedbackRouter);
app.post(
  ["/api/internal/complects/sync/apply", "/api/complects/sync/apply"],
  networkAccess.requireInternalAccess,
  express.json({ limit: "1mb" })
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(
  Fingerprint({
    parameters: [Fingerprint.useragent, Fingerprint.acceptHeaders],
  })
);

pool
  .connect()
  .then((client) => {
    client.release();
    console.log("Подключено к PostgreSQL");
    startFeedbackWorker();

    app.get("/api/health", async (_req, res) => {
      try {
        await pool.query("SELECT 1");
        res.status(200).json({ status: "ok", version });
      } catch {
        res.status(503).json({ status: "error" });
      }
    });

    app.use("/api", routes);
    app.use("/auth", AuthRootRouter);

    app.get("/resource/protected", TokenService.checkAccess, (_, res) => {
      res.status(200).json("Добро пожаловать! " + Date.now());
    });

    app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      void _next;
      markFeedbackFailure(res, err);
      if (err && typeof err === "object" && "status" in err && err.status === 413) {
        res.status(413).json({ error: "Тело запроса слишком велико" });
        return;
      }
      ErrorUtils.catchError(res, err);
    });

    app.listen(PORT, () => {
      console.log(`Сервер запущен на ${API_URL}`);
    });
  })
  .catch((err) => {
    console.error("Ошибка подключения к PostgreSQL", err);
  });
