import { Injectable } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { InjectModel } from "@nestjs/mongoose";
import { Queue } from "bullmq";
import { Model } from "mongoose";
import { objectId } from "../common/types/api";
import type { SessionUser } from "../common/types/session";
import { Announcement, AnnouncementDocument } from "../announcements/schemas/announcement.schema";
import { Notification, NotificationDocument } from "../notifications/schemas/notification.schema";
import { User, UserDocument } from "../users/schemas/user.schema";
import { QUEUE_NAMES } from "../queues/queue-names";

@Injectable()
export class DashboardService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Announcement.name)
    private readonly announcementModel: Model<AnnouncementDocument>,
    @InjectModel(Notification.name)
    private readonly notificationModel: Model<NotificationDocument>,
    @InjectQueue(QUEUE_NAMES.announcementDelivery) private readonly deliveryQueue: Queue,
    @InjectQueue(QUEUE_NAMES.notificationCleanup) private readonly cleanupQueue: Queue,
  ) {}

  async summary(current: SessionUser) {
    const tenantId = objectId(current.tenantId);
    const [activeUsers, announcements, unreadNotifications, deliveryJobs, cleanupJobs] =
      await Promise.all([
        this.userModel.countDocuments({ tenantId, status: "active" }),
        this.announcementModel.countDocuments({ tenantId }),
        this.notificationModel.countDocuments({
          tenantId,
          userId: objectId(current.id),
          readAt: { $exists: false },
        }),
        this.deliveryQueue.getJobCounts("waiting", "active", "completed", "failed", "delayed"),
        this.cleanupQueue.getJobCounts("waiting", "active", "completed", "failed", "delayed"),
      ]);

    return {
      activeUsers,
      announcements,
      unreadNotifications,
      queues: {
        announcementDelivery: deliveryJobs,
        notificationCleanup: cleanupJobs,
      },
    };
  }
}
