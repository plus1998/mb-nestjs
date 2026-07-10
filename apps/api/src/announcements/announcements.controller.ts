import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AdminGuard } from "../common/guards/admin.guard";
import { SessionGuard } from "../common/guards/session.guard";
import { ParseMongoIdPipe } from "../common/pipes/parse-mongo-id.pipe";
import type { SessionUser } from "../common/types/session";
import { AnnouncementsService } from "./announcements.service";
import { ListAnnouncementsQuery, SaveAnnouncementDto } from "./dto";

@UseGuards(SessionGuard, AdminGuard)
@Controller("announcements")
export class AnnouncementsController {
  constructor(private readonly announcementsService: AnnouncementsService) {}

  @Get()
  list(
    @CurrentUser() current: SessionUser,
    @Query() query: ListAnnouncementsQuery,
  ) {
    return this.announcementsService.list(current, query);
  }

  @Get("summary")
  summary(@CurrentUser() current: SessionUser) {
    return this.announcementsService.summary(current);
  }

  @Get("users")
  users(@CurrentUser() current: SessionUser) {
    return this.announcementsService.listUsers(current);
  }

  @Post()
  create(
    @CurrentUser() current: SessionUser,
    @Body() dto: SaveAnnouncementDto,
  ) {
    return this.announcementsService.create(current, dto);
  }

  @Patch(":id")
  update(
    @CurrentUser() current: SessionUser,
    @Param("id", ParseMongoIdPipe) id: string,
    @Body() dto: SaveAnnouncementDto,
  ) {
    return this.announcementsService.update(current, id, dto);
  }

  @Post(":id/publish")
  publish(
    @CurrentUser() current: SessionUser,
    @Param("id", ParseMongoIdPipe) id: string,
  ) {
    return this.announcementsService.publish(current, id);
  }

  @Post(":id/enqueue-undelivered")
  enqueueUndelivered(
    @CurrentUser() current: SessionUser,
    @Param("id", ParseMongoIdPipe) id: string,
  ) {
    return this.announcementsService.enqueueUndelivered(current, id);
  }

  @Delete(":id")
  removeDraft(
    @CurrentUser() current: SessionUser,
    @Param("id", ParseMongoIdPipe) id: string,
  ) {
    return this.announcementsService.removeDraft(current, id);
  }
}
