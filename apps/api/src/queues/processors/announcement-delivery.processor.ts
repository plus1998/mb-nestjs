import { Processor, WorkerHost } from "@nestjs/bullmq";
import { InjectModel } from "@nestjs/mongoose";
import { Job } from "bullmq";
import { Model } from "mongoose";
import { objectId } from "../../common/types/api";
import { NotificationsService } from "../../notifications/notifications.service";
import {
  Announcement,
  AnnouncementDocument,
} from "../../announcements/schemas/announcement.schema";
import {
  AnnouncementDelivery,
  AnnouncementDeliveryDocument,
} from "../../announcements/schemas/announcement-delivery.schema";
import { AnnouncementDeliveryJob, QUEUE_NAMES } from "../queue-names";

@Processor(QUEUE_NAMES.announcementDelivery)
export class AnnouncementDeliveryProcessor extends WorkerHost {
  constructor(
    @InjectModel(Announcement.name)
    private readonly announcementModel: Model<AnnouncementDocument>,
    @InjectModel(AnnouncementDelivery.name)
    private readonly deliveryModel: Model<AnnouncementDeliveryDocument>,
    private readonly notificationsService: NotificationsService,
  ) {
    super();
  }

  async process(job: Job<AnnouncementDeliveryJob>) {
    if (job.name !== "deliver") {
      return;
    }

    const { tenantId, announcementId, deliveryId, userId } = job.data;
    const delivery = await this.deliveryModel.findOne({
      _id: objectId(deliveryId),
      tenantId: objectId(tenantId),
      announcementId: objectId(announcementId),
      userId: objectId(userId),
    });

    if (!delivery || delivery.status === "delivered") {
      return;
    }

    const announcement = await this.announcementModel.findOne({
      _id: objectId(announcementId),
      tenantId: objectId(tenantId),
      status: "published",
    });

    if (!announcement) {
      const error = new Error("公告不存在或未发布");
      await this.markFailed(delivery, error.message);
      throw error;
    }

    try {
      await this.notificationsService.createAnnouncementNotification({
        tenantId,
        userId,
        announcementId,
        title: announcement.title,
        content: announcement.content,
      });

      await this.deliveryModel.updateOne(
        { _id: delivery._id, status: { $ne: "delivered" } },
        {
          $set: { status: "delivered", deliveredAt: new Date() },
          $unset: { error: 1 },
        },
      );
    } catch (error) {
      await this.markFailed(
        delivery,
        error instanceof Error ? error.message : "投递失败",
      );
      throw error;
    }
  }

  private async markFailed(
    delivery: AnnouncementDeliveryDocument,
    error: string,
  ) {
    await this.deliveryModel.updateOne(
      { _id: delivery._id, status: { $ne: "delivered" } },
      {
        $set: { status: "failed", error },
        $unset: { deliveredAt: 1 },
      },
    );
  }
}
