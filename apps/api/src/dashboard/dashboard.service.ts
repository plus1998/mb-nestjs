import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import {
  AnnouncementDelivery,
  AnnouncementDeliveryDocument,
} from "../announcements/schemas/announcement-delivery.schema";
import {
  Announcement,
  AnnouncementDocument,
} from "../announcements/schemas/announcement.schema";
import { objectId } from "../common/types/api";
import type { SessionUser } from "../common/types/session";
import {
  Notification,
  NotificationDocument,
} from "../notifications/schemas/notification.schema";
import { User, UserDocument } from "../users/schemas/user.schema";

@Injectable()
export class DashboardService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Announcement.name)
    private readonly announcementModel: Model<AnnouncementDocument>,
    @InjectModel(AnnouncementDelivery.name)
    private readonly deliveryModel: Model<AnnouncementDeliveryDocument>,
    @InjectModel(Notification.name)
    private readonly notificationModel: Model<NotificationDocument>,
  ) {}

  async summary(current: SessionUser) {
    const tenantId = objectId(current.tenantId);
    const [activeUsers, announcements, unreadNotifications, deliveryCounts] =
      await Promise.all([
        this.userModel.countDocuments({ tenantId, status: "active" }),
        this.announcementModel.countDocuments({ tenantId }),
        this.notificationModel.countDocuments({
          tenantId,
          userId: objectId(current.id),
          readAt: { $exists: false },
        }),
        this.deliveryModel.aggregate<{
          _id: "pending" | "delivered" | "failed";
          count: number;
        }>([
          { $match: { tenantId } },
          { $group: { _id: "$status", count: { $sum: 1 } } },
        ]),
      ]);

    const counts = Object.fromEntries(
      deliveryCounts.map((item) => [item._id, item.count]),
    );
    return {
      activeUsers,
      announcements,
      unreadNotifications,
      queues: {
        // 保留原字段结构以兼容前端，但数据只来自当前租户的 delivery 文档。
        announcementDelivery: {
          waiting: counts.pending || 0,
          active: 0,
          completed: counts.delivered || 0,
          failed: counts.failed || 0,
          delayed: 0,
        },
      },
    };
  }
}
