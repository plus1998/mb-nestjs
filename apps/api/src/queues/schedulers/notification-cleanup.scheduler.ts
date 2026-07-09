import { InjectQueue } from "@nestjs/bullmq";
import { Injectable, Logger, OnApplicationBootstrap } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Queue } from "bullmq";
import type { AppConfiguration } from "../../config/configuration";
import { NotificationCleanupJob, QUEUE_NAMES } from "../queue-names";

@Injectable()
export class NotificationCleanupScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(NotificationCleanupScheduler.name);

  constructor(
    @InjectQueue(QUEUE_NAMES.notificationCleanup)
    private readonly queue: Queue<NotificationCleanupJob>,
    private readonly configService: ConfigService<AppConfiguration>,
  ) {}

  async onApplicationBootstrap() {
    const cron = this.configService.getOrThrow("bullmq.cleanupCron", { infer: true });
    const olderThanDays = this.configService.getOrThrow("bullmq.cleanupDays", { infer: true });

    await this.queue.upsertJobScheduler(
      "read-notification-cleanup",
      { pattern: cron },
      {
        name: "cleanup-read-notifications",
        data: { olderThanDays },
        opts: {
          removeOnComplete: { count: 10 },
          removeOnFail: { count: 10 },
        },
      },
    );

    this.logger.log(`scheduled read notification cleanup with cron "${cron}"`);
  }
}
