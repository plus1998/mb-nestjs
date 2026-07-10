import { timingSafeEqual } from "node:crypto";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { createBullBoard } from "@bull-board/api";
import { ExpressAdapter } from "@bull-board/express";
import { getQueueToken } from "@nestjs/bullmq";
import { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Queue } from "bullmq";
import { NextFunction, Request, Response } from "express";
import type { AppConfiguration } from "../config/configuration";
import { QUEUE_NAMES } from "./queue-names";

export function mountBullBoard(app: INestApplication) {
  const configService = app.get(ConfigService<AppConfiguration>);
  const config = configService.getOrThrow("bullBoard", { infer: true });
  if (!config.enabled) {
    return;
  }
  if (!config.username || !config.password) {
    throw new Error("Bull Board credentials are missing");
  }

  const serverAdapter = new ExpressAdapter();
  serverAdapter.setBasePath(config.path);

  const queues = [
    app.get<Queue>(getQueueToken(QUEUE_NAMES.announcementDelivery)),
    app.get<Queue>(getQueueToken(QUEUE_NAMES.notificationCleanup)),
  ];

  createBullBoard({
    queues: queues.map(
      (queue) =>
        new BullMQAdapter(queue, {
          readOnlyMode: true,
          allowRetries: false,
        }),
    ),
    serverAdapter,
  });

  const expressApp = app.getHttpAdapter().getInstance();
  expressApp.use(
    config.path,
    createBasicAuthMiddleware(config.username, config.password),
    serverAdapter.getRouter(),
  );
}

function createBasicAuthMiddleware(
  expectedUsername: string,
  expectedPassword: string,
) {
  return (request: Request, response: Response, next: NextFunction) => {
    const credentials = parseBasicCredentials(request.get("authorization"));
    if (
      !credentials ||
      !safeEqual(credentials.username, expectedUsername) ||
      !safeEqual(credentials.password, expectedPassword)
    ) {
      response.setHeader(
        "WWW-Authenticate",
        'Basic realm="Bull Board", charset="UTF-8"',
      );
      response.status(401).send("Bull Board requires operations credentials.");
      return;
    }
    next();
  };
}

function parseBasicCredentials(header?: string) {
  if (!header?.startsWith("Basic ")) return undefined;
  try {
    const decoded = Buffer.from(
      header.slice("Basic ".length),
      "base64",
    ).toString("utf8");
    const separator = decoded.indexOf(":");
    if (separator < 0) return undefined;
    return {
      username: decoded.slice(0, separator),
      password: decoded.slice(separator + 1),
    };
  } catch {
    return undefined;
  }
}

function safeEqual(actual: string, expected: string) {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  return (
    actualBuffer.length === expectedBuffer.length &&
    timingSafeEqual(actualBuffer, expectedBuffer)
  );
}
