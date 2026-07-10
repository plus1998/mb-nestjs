import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import {
  AnnouncementDelivery,
  AnnouncementDeliverySchema,
} from "../announcements/schemas/announcement-delivery.schema";
import {
  Announcement,
  AnnouncementSchema,
} from "../announcements/schemas/announcement.schema";
import {
  Notification,
  NotificationSchema,
} from "../notifications/schemas/notification.schema";
import { User, UserSchema } from "../users/schemas/user.schema";
import { DashboardController } from "./dashboard.controller";
import { DashboardService } from "./dashboard.service";

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: Announcement.name, schema: AnnouncementSchema },
      { name: AnnouncementDelivery.name, schema: AnnouncementDeliverySchema },
      { name: Notification.name, schema: NotificationSchema },
    ]),
  ],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
