import { access } from "node:fs/promises";
import { join } from "node:path";
import { InjectQueue } from "@nestjs/bullmq";
import {
  Controller,
  Get,
  Inject,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectConnection } from "@nestjs/mongoose";
import { Queue } from "bullmq";
import { Connection } from "mongoose";
import type { RedisClientType } from "redis";
import type { AppConfiguration } from "./config/configuration";
import { QUEUE_NAMES } from "./queues/queue-names";
import { REDIS_CLIENT } from "./redis/redis.module";

const HEALTH_TIMEOUT_MS = 3_000;

@Controller("health")
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(
    @InjectConnection() private readonly mongo: Connection,
    @Inject(REDIS_CLIENT) private readonly redis: RedisClientType,
    @InjectQueue(QUEUE_NAMES.announcementDelivery)
    private readonly deliveryQueue: Queue,
    @InjectQueue(QUEUE_NAMES.notificationCleanup)
    private readonly cleanupQueue: Queue,
    private readonly configService: ConfigService<AppConfiguration>,
  ) {}

  @Get("live")
  live() {
    return { ok: true, timestamp: new Date().toISOString() };
  }

  @Get()
  async ready() {
    const staticRoot = this.configService.getOrThrow("app.staticRoot", {
      infer: true,
    });
    const checks = {
      mongo: () => {
        if (!this.mongo.db) {
          throw new Error("MongoDB connection is not ready");
        }
        return this.mongo.db.admin().ping();
      },
      redis: () => this.redis.ping(),
      announcementQueue: () => this.deliveryQueue.getJobCounts("waiting"),
      cleanupQueue: () => this.cleanupQueue.getJobCounts("waiting"),
      staticAssets: () => access(join(staticRoot, "index.html")),
    };

    const entries = await Promise.all(
      Object.entries(checks).map(async ([name, check]) => {
        try {
          await withTimeout(Promise.resolve(check()), HEALTH_TIMEOUT_MS);
          return [name, "up"] as const;
        } catch (error) {
          this.logger.error(
            `health dependency ${name} failed`,
            error instanceof Error ? error.stack : "",
          );
          return [name, "down"] as const;
        }
      }),
    );
    const dependencies = Object.fromEntries(entries);
    const ok = entries.every(([, status]) => status === "up");
    const payload = { ok, dependencies, timestamp: new Date().toISOString() };

    if (!ok) {
      throw new ServiceUnavailableException(payload);
    }
    return payload;
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number) {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("health check timed out")),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
