import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { InjectModel } from "@nestjs/mongoose";
import { Job, JobState, Queue } from "bullmq";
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

type DeliveryJobAction =
  | "enqueued"
  | "retriedFailed"
  | "retriedCompleted"
  | "recreated"
  | "alreadyQueued";

type DeliveryEnqueueStats = {
  total: number;
  enqueued: number;
  retriedFailed: number;
  retriedCompleted: number;
  recreated: number;
  alreadyQueued: number;
};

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
    const filter: Record<string, unknown> = {
      tenantId: objectId(current.tenantId),
    };
    if (query.status && query.status !== "all") {
      filter.status = query.status;
    }

    const [items, total] = await Promise.all([
      this.announcementModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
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
    const [total, draft, published, pending, delivered, failed] =
      await Promise.all([
        this.announcementModel.countDocuments({ tenantId }),
        this.announcementModel.countDocuments({ tenantId, status: "draft" }),
        this.announcementModel.countDocuments({
          tenantId,
          status: "published",
        }),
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
      targetUserIds:
        dto.audience === "selected" ? dto.targetUserIds.map(objectId) : [],
      status: "draft",
    });
    return this.toPayload(announcement);
  }

  async update(current: SessionUser, id: string, dto: SaveAnnouncementDto) {
    const announcement = await this.findTenantAnnouncement(
      current.tenantId,
      id,
    );
    if (announcement.status === "published") {
      throw new BadRequestException("已发布公告不能修改");
    }

    announcement.title = dto.title;
    announcement.content = dto.content;
    announcement.audience = dto.audience as AnnouncementAudience;
    announcement.targetUserIds =
      dto.audience === "selected" ? dto.targetUserIds.map(objectId) : [];
    await announcement.save();
    return this.toPayload(announcement);
  }

  async removeDraft(current: SessionUser, id: string) {
    const announcement = await this.findTenantAnnouncement(
      current.tenantId,
      id,
    );
    if (announcement.status !== "draft") {
      throw new BadRequestException("只能删除草稿");
    }
    await announcement.deleteOne();
    return { ok: true };
  }

  async publish(current: SessionUser, id: string) {
    let announcement = await this.findTenantAnnouncement(current.tenantId, id);

    if (announcement.status === "draft") {
      const recipients = await this.resolveRecipients(
        current.tenantId,
        announcement,
      );
      const recipientIds = recipients.map((user) => user._id);
      if (recipientIds.length === 0) {
        throw new BadRequestException("没有可投递用户");
      }

      await this.reconcileDraftDeliveries(
        current.tenantId,
        announcement._id,
        recipientIds,
      );
      await this.ensureDeliveryRecords(
        current.tenantId,
        announcement._id,
        recipientIds,
      );

      const recipientCount = await this.countDeliveries(
        current.tenantId,
        announcement._id,
      );
      await this.announcementModel.updateOne(
        {
          _id: announcement._id,
          tenantId: objectId(current.tenantId),
          status: "draft",
        },
        {
          $set: {
            status: "published",
            publishedAt: new Date(),
            recipientCount,
          },
        },
      );
    }

    announcement = await this.findTenantAnnouncement(current.tenantId, id);
    if (announcement.status !== "published") {
      throw new Error(`公告 ${announcement._id.toString()} 发布状态更新失败`);
    }

    const repair = await this.backfillPublishedDeliveries(
      current.tenantId,
      announcement,
    );
    await this.enqueueNonDelivered(current.tenantId, announcement._id);

    if (repair.missingDeliveries > 0) {
      throw new Error(
        `公告 ${announcement._id.toString()} 仍缺少 ${repair.missingDeliveries} 条投递记录（期望 ${announcement.recipientCount}，实际 ${repair.deliveryRecords}）`,
      );
    }

    return this.toPayload(announcement);
  }

  async enqueueUndelivered(current: SessionUser, id: string) {
    const announcement = await this.findTenantAnnouncement(
      current.tenantId,
      id,
    );
    if (announcement.status !== "published") {
      throw new BadRequestException("公告尚未发布");
    }

    const repair = await this.backfillPublishedDeliveries(
      current.tenantId,
      announcement,
    );
    const stats = await this.enqueueNonDelivered(
      current.tenantId,
      announcement._id,
    );
    const retried = stats.retriedFailed + stats.retriedCompleted;

    return {
      expectedRecipients: announcement.recipientCount,
      deliveryRecords: repair.deliveryRecords,
      missingDeliveries: repair.missingDeliveries,
      total: stats.total,
      backfilled: repair.backfilled,
      enqueued: stats.enqueued,
      retried,
      retriedFailed: stats.retriedFailed,
      retriedCompleted: stats.retriedCompleted,
      recreated: stats.recreated,
      alreadyQueued: stats.alreadyQueued,
      count: stats.enqueued + retried + stats.recreated,
    };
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

  private async resolveRecipients(
    tenantId: string,
    announcement: AnnouncementDocument,
  ) {
    const filter: Record<string, unknown> = {
      tenantId: objectId(tenantId),
      status: "active",
    };
    if (announcement.audience === "selected") {
      filter._id = { $in: announcement.targetUserIds };
    }
    if (announcement.status === "published" && announcement.publishedAt) {
      filter.createdAt = { $lte: announcement.publishedAt };
    }
    return this.userModel.find(filter);
  }

  private async reconcileDraftDeliveries(
    tenantId: string,
    announcementId: Types.ObjectId,
    userIds: Types.ObjectId[],
  ) {
    const uniqueUserIds = this.uniqueObjectIds(userIds);
    await this.deliveryModel.deleteMany({
      tenantId: objectId(tenantId),
      announcementId,
      userId: { $nin: uniqueUserIds },
    });
  }

  private async backfillPublishedDeliveries(
    tenantId: string,
    announcement: AnnouncementDocument,
  ) {
    let deliveryRecords = await this.countDeliveries(
      tenantId,
      announcement._id,
    );
    let backfilled = 0;

    if (deliveryRecords < announcement.recipientCount) {
      const recipients = await this.resolveRecipients(tenantId, announcement);
      const result = await this.ensureDeliveryRecords(
        tenantId,
        announcement._id,
        recipients.map((user) => user._id),
      );
      backfilled = result.backfilled;
      deliveryRecords = await this.countDeliveries(tenantId, announcement._id);
    }

    return {
      backfilled,
      deliveryRecords,
      missingDeliveries: Math.max(
        announcement.recipientCount - deliveryRecords,
        0,
      ),
    };
  }

  private countDeliveries(tenantId: string, announcementId: Types.ObjectId) {
    return this.deliveryModel.countDocuments({
      tenantId: objectId(tenantId),
      announcementId,
    });
  }

  private async ensureDeliveryRecords(
    tenantId: string,
    announcementId: Types.ObjectId,
    userIds: Types.ObjectId[],
  ) {
    const tenantObjectId = objectId(tenantId);
    const uniqueUserIds = this.uniqueObjectIds(userIds);
    let backfilled = 0;

    for (const userId of uniqueUserIds) {
      try {
        const result = await this.deliveryModel.updateOne(
          { tenantId: tenantObjectId, announcementId, userId },
          {
            $setOnInsert: {
              tenantId: tenantObjectId,
              announcementId,
              userId,
              status: "pending",
            },
          },
          { upsert: true },
        );
        backfilled += result.upsertedCount;
      } catch (error) {
        if (!this.isDuplicateKeyError(error)) {
          throw error;
        }
      }
    }

    if (uniqueUserIds.length > 0) {
      const existingCount = await this.deliveryModel.countDocuments({
        tenantId: tenantObjectId,
        announcementId,
        userId: { $in: uniqueUserIds },
      });
      if (existingCount !== uniqueUserIds.length) {
        throw new Error(
          `公告 ${announcementId.toString()} 投递记录补齐不完整：期望 ${uniqueUserIds.length}，实际 ${existingCount}`,
        );
      }
    }

    return { backfilled };
  }

  private uniqueObjectIds(userIds: Types.ObjectId[]) {
    return [
      ...new Map(userIds.map((userId) => [userId.toString(), userId])).values(),
    ];
  }

  private async enqueueNonDelivered(
    tenantId: string,
    announcementId: Types.ObjectId,
  ) {
    const deliveries = await this.deliveryModel.find({
      tenantId: objectId(tenantId),
      announcementId,
      status: { $ne: "delivered" },
    });
    const stats: DeliveryEnqueueStats = {
      total: deliveries.length,
      enqueued: 0,
      retriedFailed: 0,
      retriedCompleted: 0,
      recreated: 0,
      alreadyQueued: 0,
    };

    for (const delivery of deliveries) {
      const action = await this.ensureDeliveryJob(
        tenantId,
        announcementId,
        delivery._id,
        delivery.userId,
      );
      stats[action] += 1;
    }

    return stats;
  }

  private async ensureDeliveryJob(
    tenantId: string,
    announcementId: Types.ObjectId,
    deliveryId: Types.ObjectId,
    userId: Types.ObjectId,
  ): Promise<DeliveryJobAction> {
    const data: AnnouncementDeliveryJob = {
      tenantId,
      announcementId: announcementId.toString(),
      deliveryId: deliveryId.toString(),
      userId: userId.toString(),
    };
    const jobId = this.deliveryJobId(announcementId, userId);
    const existingJob = await this.deliveryQueue.getJob(jobId);

    if (!existingJob) {
      await this.createDeliveryJob(data, jobId);
      return "enqueued";
    }

    const state = await existingJob.getState();
    if (state === "failed" || state === "completed") {
      return this.retryFinishedDeliveryJob(existingJob, state, data, jobId);
    }
    if (this.isQueuedJobState(state)) {
      return "alreadyQueued";
    }

    return this.recreateUnknownDeliveryJob(data, jobId);
  }

  private async retryFinishedDeliveryJob(
    job: Job<AnnouncementDeliveryJob>,
    state: "failed" | "completed",
    data: AnnouncementDeliveryJob,
    jobId: string,
  ): Promise<DeliveryJobAction> {
    try {
      await job.updateData(data);
      await job.retry(state, {
        resetAttemptsMade: true,
        resetAttemptsStarted: true,
      });
      return state === "failed" ? "retriedFailed" : "retriedCompleted";
    } catch (error) {
      const currentJob = await this.deliveryQueue.getJob(jobId);
      if (!currentJob) {
        await this.createDeliveryJob(data, jobId);
        return "recreated";
      }

      const currentState = await currentJob.getState();
      if (this.isQueuedJobState(currentState)) {
        return "alreadyQueued";
      }
      throw error;
    }
  }

  private async recreateUnknownDeliveryJob(
    data: AnnouncementDeliveryJob,
    jobId: string,
  ): Promise<DeliveryJobAction> {
    const removed = await this.deliveryQueue.remove(jobId);
    if (removed === 1) {
      await this.createDeliveryJob(data, jobId);
      return "recreated";
    }

    const currentJob = await this.deliveryQueue.getJob(jobId);
    if (!currentJob) {
      await this.createDeliveryJob(data, jobId);
      return "recreated";
    }

    const currentState = await currentJob.getState();
    if (currentState === "failed" || currentState === "completed") {
      return this.retryFinishedDeliveryJob(
        currentJob,
        currentState,
        data,
        jobId,
      );
    }
    if (this.isQueuedJobState(currentState)) {
      return "alreadyQueued";
    }

    throw new Error(`投递任务 ${jobId} 状态未知且无法安全重建`);
  }

  private createDeliveryJob(data: AnnouncementDeliveryJob, jobId: string) {
    return this.deliveryQueue.add("deliver", data, {
      jobId,
      attempts: 3,
      backoff: { type: "exponential", delay: 2000 },
      removeOnComplete: { age: 60 * 60 * 24 },
      removeOnFail: { age: 60 * 60 * 24 },
    });
  }

  private deliveryJobId(
    announcementId: Types.ObjectId,
    userId: Types.ObjectId,
  ) {
    return `announcement-${announcementId.toString()}-user-${userId.toString()}`;
  }

  private isQueuedJobState(state: JobState | "unknown") {
    return (
      state === "waiting" ||
      state === "active" ||
      state === "delayed" ||
      state === "prioritized" ||
      state === "waiting-children"
    );
  }

  private isDuplicateKeyError(error: unknown): error is { code: number } {
    return (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: unknown }).code === 11000
    );
  }

  private async toPayload(item: AnnouncementDocument) {
    const deliveryFilter = {
      tenantId: item.tenantId,
      announcementId: item._id,
    };
    const [pending, delivered, failed] = await Promise.all([
      this.deliveryModel.countDocuments({
        ...deliveryFilter,
        status: "pending",
      }),
      this.deliveryModel.countDocuments({
        ...deliveryFilter,
        status: "delivered",
      }),
      this.deliveryModel.countDocuments({
        ...deliveryFilter,
        status: "failed",
      }),
    ]);

    return {
      id: item._id.toString(),
      title: item.title,
      content: item.content,
      status: item.status as AnnouncementStatus,
      audience: item.audience,
      targetUserIds: item.targetUserIds.map((targetUserId) =>
        targetUserId.toString(),
      ),
      recipientCount: item.recipientCount,
      delivery: { pending, delivered, failed },
      publishedAt: item.publishedAt,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    };
  }
}
