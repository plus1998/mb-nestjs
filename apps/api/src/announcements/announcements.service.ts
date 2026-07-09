import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { InjectModel } from "@nestjs/mongoose";
import { Queue } from "bullmq";
import { Model, Types } from "mongoose";
import { objectId, pagination } from "../common/types/api";
import type { SessionUser } from "../common/types/session";
import { User, UserDocument } from "../users/schemas/user.schema";
import { QUEUE_NAMES, AnnouncementDeliveryJob } from "../queues/queue-names";
import {
  Announcement,
  AnnouncementAudience,
  AnnouncementDocument,
  AnnouncementStatus,
} from "./schemas/announcement.schema";
import {
  AnnouncementDelivery,
  AnnouncementDeliveryDocument,
} from "./schemas/announcement-delivery.schema";
import { ListAnnouncementsQuery, SaveAnnouncementDto } from "./dto";

@Injectable()
export class AnnouncementsService {
  constructor(
    @InjectModel(Announcement.name)
    private readonly announcementModel: Model<AnnouncementDocument>,
    @InjectModel(AnnouncementDelivery.name)
    private readonly deliveryModel: Model<AnnouncementDeliveryDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    @InjectQueue(QUEUE_NAMES.announcementDelivery)
    private readonly deliveryQueue: Queue<AnnouncementDeliveryJob>,
  ) {}

  async list(current: SessionUser, query: ListAnnouncementsQuery) {
    const { page, limit, skip } = pagination(query);
    const filter: Record<string, unknown> = { tenantId: objectId(current.tenantId) };
    if (query.status && query.status !== "all") {
      filter.status = query.status;
    }

    const [items, total] = await Promise.all([
      this.announcementModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      this.announcementModel.countDocuments(filter),
    ]);

    return {
      page,
      limit,
      total,
      items: await Promise.all(items.map((item) => this.toPayload(item))),
    };
  }

  async summary(current: SessionUser) {
    const tenantId = objectId(current.tenantId);
    const [total, draft, published, pending, delivered, failed] = await Promise.all([
      this.announcementModel.countDocuments({ tenantId }),
      this.announcementModel.countDocuments({ tenantId, status: "draft" }),
      this.announcementModel.countDocuments({ tenantId, status: "published" }),
      this.deliveryModel.countDocuments({ tenantId, status: "pending" }),
      this.deliveryModel.countDocuments({ tenantId, status: "delivered" }),
      this.deliveryModel.countDocuments({ tenantId, status: "failed" }),
    ]);

    return { total, draft, published, pending, delivered, failed };
  }

  async listUsers(current: SessionUser) {
    const users = await this.userModel
      .find({ tenantId: objectId(current.tenantId), status: "active" })
      .sort({ username: 1 });
    return users.map((user) => ({
      id: user._id.toString(),
      username: user.username,
      role: user.role,
      profile: user.profile || {},
    }));
  }

  async create(current: SessionUser, dto: SaveAnnouncementDto) {
    const announcement = await this.announcementModel.create({
      tenantId: objectId(current.tenantId),
      title: dto.title,
      content: dto.content,
      audience: dto.audience,
      targetUserIds: dto.audience === "selected" ? dto.targetUserIds.map(objectId) : [],
      status: "draft",
    });
    return this.toPayload(announcement);
  }

  async update(current: SessionUser, id: string, dto: SaveAnnouncementDto) {
    const announcement = await this.findTenantAnnouncement(current.tenantId, id);
    if (announcement.status === "published") {
      throw new BadRequestException("已发布公告不能修改");
    }

    announcement.title = dto.title;
    announcement.content = dto.content;
    announcement.audience = dto.audience as AnnouncementAudience;
    announcement.targetUserIds = dto.audience === "selected" ? dto.targetUserIds.map(objectId) : [];
    await announcement.save();
    return this.toPayload(announcement);
  }

  async removeDraft(current: SessionUser, id: string) {
    const announcement = await this.findTenantAnnouncement(current.tenantId, id);
    if (announcement.status !== "draft") {
      throw new BadRequestException("只能删除草稿");
    }
    await announcement.deleteOne();
    return { ok: true };
  }

  async publish(current: SessionUser, id: string) {
    const announcement = await this.findTenantAnnouncement(current.tenantId, id);
    if (announcement.status === "published") {
      return this.toPayload(announcement);
    }

    const recipients = await this.resolveRecipients(current.tenantId, announcement);
    if (!recipients.length) {
      throw new BadRequestException("没有可投递用户");
    }

    announcement.status = "published";
    announcement.publishedAt = new Date();
    announcement.recipientCount = recipients.length;
    await announcement.save();

    await this.enqueueDeliveries(current.tenantId, announcement, recipients.map((user) => user._id));
    return this.toPayload(announcement);
  }

  async enqueueUndelivered(current: SessionUser, id: string) {
    const announcement = await this.findTenantAnnouncement(current.tenantId, id);
    const deliveries = await this.deliveryModel.find({
      tenantId: objectId(current.tenantId),
      announcementId: announcement._id,
      status: { $ne: "delivered" },
    });

    for (const delivery of deliveries) {
      await this.addDeliveryJob(current.tenantId, announcement._id, delivery._id, delivery.userId);
    }

    return { count: deliveries.length };
  }

  private async findTenantAnnouncement(tenantId: string, id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException("公告不存在");
    }
    const announcement = await this.announcementModel.findOne({
      _id: objectId(id),
      tenantId: objectId(tenantId),
    });
    if (!announcement) {
      throw new NotFoundException("公告不存在");
    }
    return announcement;
  }

  private async resolveRecipients(tenantId: string, announcement: AnnouncementDocument) {
    const filter: Record<string, unknown> = {
      tenantId: objectId(tenantId),
      status: "active",
    };
    if (announcement.audience === "selected") {
      filter._id = { $in: announcement.targetUserIds };
    }
    return this.userModel.find(filter);
  }

  private async enqueueDeliveries(
    tenantId: string,
    announcement: AnnouncementDocument,
    userIds: Types.ObjectId[],
  ) {
    for (const userId of userIds) {
      const delivery = await this.deliveryModel.findOneAndUpdate(
        {
          tenantId: objectId(tenantId),
          announcementId: announcement._id,
          userId,
        },
        {
          $setOnInsert: {
            tenantId: objectId(tenantId),
            announcementId: announcement._id,
            userId,
            status: "pending",
          },
          $set: { error: undefined },
        },
        { upsert: true, returnDocument: "after" },
      );

      await this.addDeliveryJob(tenantId, announcement._id, delivery._id, userId);
    }
  }

  private addDeliveryJob(
    tenantId: string,
    announcementId: Types.ObjectId,
    deliveryId: Types.ObjectId,
    userId: Types.ObjectId,
  ) {
    return this.deliveryQueue.add(
      "deliver",
      {
        tenantId,
        announcementId: announcementId.toString(),
        deliveryId: deliveryId.toString(),
        userId: userId.toString(),
      },
      {
        jobId: `announcement-${announcementId.toString()}-user-${userId.toString()}`,
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: { age: 60 * 60 * 24 },
        removeOnFail: { age: 60 * 60 * 24 },
      },
    );
  }

  private async toPayload(item: AnnouncementDocument) {
    const [pending, delivered, failed] = await Promise.all([
      this.deliveryModel.countDocuments({ announcementId: item._id, status: "pending" }),
      this.deliveryModel.countDocuments({ announcementId: item._id, status: "delivered" }),
      this.deliveryModel.countDocuments({ announcementId: item._id, status: "failed" }),
    ]);

    return {
      id: item._id.toString(),
      title: item.title,
      content: item.content,
      status: item.status as AnnouncementStatus,
      audience: item.audience,
      targetUserIds: item.targetUserIds.map((id) => id.toString()),
      recipientCount: item.recipientCount,
      delivery: { pending, delivered, failed },
      publishedAt: item.publishedAt,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    };
  }
}
