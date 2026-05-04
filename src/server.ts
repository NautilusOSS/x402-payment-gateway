import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import pino from "pino";
import pinoHttp from "pino-http";
import { config } from "./config";
import { HttpError } from "./errors";
import { healthRouter } from "./routes/health";
import { workflowsRouter } from "./routes/workflows";

const logger = pino({ level: process.env.LOG_LEVEL ?? "info" });

export const app = express();

app.use(
  cors(
    config.corsAllowedOrigins === null
      ? {}
      : { origin: config.corsAllowedOrigins }
  )
);

app.use(
  pinoHttp({
    logger,
    autoLogging: true,
  })
);
app.use(express.json());

app.use("/workflows", workflowsRouter);
app.use("/health", healthRouter);

const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (res.headersSent) {
    return;
  }

  if (err instanceof HttpError) {
    req.log?.warn({ err }, "request failed");
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
    });
    return;
  }

  req.log?.error({ err }, "request failed");
  const message = err instanceof Error ? err.message : "Internal Server Error";
  res.status(500).json({
    error: message,
    code: "INTERNAL_ERROR",
  });
};

app.use(errorHandler);
