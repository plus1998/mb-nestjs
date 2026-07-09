import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { objectId, pagination } from "../common/types/api";
import type { SessionUser } from "../common/types/session";
import { Notification, NotificationDocument } from "./schemas/notification.schema";

@Injectable()
export class NotificationsService {
  constructor(
    @InjectModel(Notification.name)
    private readonly notificationModel: Model<NotificationDocument>,
  ) {}

  async list(current: SessionUser, query: { page?: number; limit?: number }) {
    const { page, limit, skip } = pagination(query);
    const filter = { tenantId: objectId(current.tenantId), userId: objectId(current.id) };

    const [items, total, unread] = await Promise.all([
      this.notificationModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      this.notificationModel.countDocuments(filter),
      this.unreadCount(current),
    ]);

    return { page, limit, total, unread, items: items.map((item) => this.toPayload(item)) };
  }

  unreadCount(current: SessionUser) {
    return this.notificationModel.countDocuments({
      tenantId: objectId(current.tenantId),
      userId: objectId(current.id),
      readAt: { $exists: false },
    });
  }

  async markRead(current: SessionUser, id: string) {
    await this.notificationModel.updateOne(
      { _id: objectId(id), tenantId: objectId(current.tenantId), userId: objectId(current.id) },
      { $set: { readAt: new Date() } },
    );
    return { ok: true };
  }

  async markAllRead(current: SessionUser) {
    await this.notificationModel.updateMany(
      {
        tenantId: objectId(current.tenantId),
        userId: objectId(current.id),
        readAt: { $exists: false },
      },
      { $set: { readAt: new Date() } },
    );
    return { ok: true };
  }

  async createAnnouncementNotification(input: {
    tenantId: string;
    userId: string;
    announcementId: string;
    title: string;
    content: string;
  }) {
    const notification = await this.notificationModel.create({
      tenantId: objectId(input.tenantId),
      userId: objectId(input.userId),
      sourceId: objectId(input.announcementId),
      type: "announcement",
      title: input.title,
      content: input.content,
    });
    return this.toPayload(notification);
  }

  async cleanupReadOlderThan(days: number) {
    const before = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const result = await this.notificationModel.deleteMany({
      readAt: { $exists: true, $lt: before },
    });
    return result.deletedCount || 0;
  }

  private toPayload(item: NotificationDocument) {
    return {
      id: item._id.toString(),
      title: item.title,
      content: item.content,
      type: item.type,
      sourceId: item.sourceId?.toString(),
      readAt: item.readAt,
      createdAt: item.createdAt,
    };
  }
}
