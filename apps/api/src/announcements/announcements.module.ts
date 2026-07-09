import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { QueuesModule } from "../queues/queues.module";
import { User, UserSchema } from "../users/schemas/user.schema";
import { Announcement, AnnouncementSchema } from "./schemas/announcement.schema";
import {
  AnnouncementDelivery,
  AnnouncementDeliverySchema,
} from "./schemas/announcement-delivery.schema";
import { AnnouncementsController } from "./announcements.controller";
import { AnnouncementsService } from "./announcements.service";

@Module({
  imports: [
    QueuesModule,
    MongooseModule.forFeature([
      { name: Announcement.name, schema: AnnouncementSchema },
      { name: AnnouncementDelivery.name, schema: AnnouncementDeliverySchema },
      { name: User.name, schema: UserSchema },
    ]),
  ],
  controllers: [AnnouncementsController],
  providers: [AnnouncementsService],
})
export class AnnouncementsModule {}
