import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Job } from "bullmq";
import { NotificationsService } from "../../notifications/notifications.service";
import { NotificationCleanupJob, QUEUE_NAMES } from "../queue-names";

@Processor(QUEUE_NAMES.notificationCleanup)
export class NotificationCleanupProcessor extends WorkerHost {
  constructor(private readonly notificationsService: NotificationsService) {
    super();
  }

  async process(job: Job<NotificationCleanupJob>) {
    if (job.name !== "cleanup-read-notifications") {
      return;
    }

    const deleted = await this.notificationsService.cleanupReadOlderThan(job.data.olderThanDays);
    return { deleted };
  }
}
