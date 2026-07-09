import { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { getQueueToken } from "@nestjs/bullmq";
import { ExpressAdapter } from "@bull-board/express";
import { createBullBoard } from "@bull-board/api";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { Queue } from "bullmq";
import { Request, Response, NextFunction } from "express";
import type { AppConfiguration } from "../config/configuration";
import { QUEUE_NAMES } from "./queue-names";

export function mountBullBoard(app: INestApplication) {
  const configService = app.get(ConfigService<AppConfiguration>);
  const enabled = configService.getOrThrow("bullBoard.enabled", { infer: true });
  if (!enabled) {
    return;
  }

  const basePath = configService.getOrThrow("bullBoard.path", { infer: true });
  const serverAdapter = new ExpressAdapter();
  serverAdapter.setBasePath(basePath);

  const queues = [
    app.get<Queue>(getQueueToken(QUEUE_NAMES.announcementDelivery)),
    app.get<Queue>(getQueueToken(QUEUE_NAMES.notificationCleanup)),
  ];

  createBullBoard({
    queues: queues.map((queue) => new BullMQAdapter(queue)),
    serverAdapter,
  });

  const expressApp = app.getHttpAdapter().getInstance();
  expressApp.use(basePath, requireAdminSession, serverAdapter.getRouter());
}

function requireAdminSession(request: Request, response: Response, next: NextFunction) {
  if (request.session.user?.role === "admin") {
    next();
    return;
  }

  response.status(401).send("Bull Board requires an active admin session.");
}
