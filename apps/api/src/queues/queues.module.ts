import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { MongooseModule } from "@nestjs/mongoose";
import type { AppConfiguration } from "../config/configuration";
import {
  Announcement,
  AnnouncementSchema,
} from "../announcements/schemas/announcement.schema";
import {
  AnnouncementDelivery,
  AnnouncementDeliverySchema,
} from "../announcements/schemas/announcement-delivery.schema";
import { NotificationsModule } from "../notifications/notifications.module";
import { AnnouncementDeliveryProcessor } from "./processors/announcement-delivery.processor";
import { NotificationCleanupProcessor } from "./processors/notification-cleanup.processor";
import { NotificationCleanupScheduler } from "./schedulers/notification-cleanup.scheduler";
import { QUEUE_NAMES } from "./queue-names";

@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfiguration>) => {
        const redis = configService.getOrThrow("bullmq.redis", { infer: true });
        return {
          prefix: configService.getOrThrow("bullmq.prefix", { infer: true }),
          connection: {
            host: redis.host,
            port: redis.port,
            password: redis.password,
            db: redis.db,
            maxRetriesPerRequest: null,
          },
        };
      },
    }),
    BullModule.registerQueue(
      { name: QUEUE_NAMES.announcementDelivery },
      { name: QUEUE_NAMES.notificationCleanup },
    ),
    MongooseModule.forFeature([
      { name: Announcement.name, schema: AnnouncementSchema },
      { name: AnnouncementDelivery.name, schema: AnnouncementDeliverySchema },
    ]),
    NotificationsModule,
  ],
  providers: [
    AnnouncementDeliveryProcessor,
    NotificationCleanupProcessor,
    NotificationCleanupScheduler,
  ],
  exports: [BullModule],
})
export class QueuesModule {}
