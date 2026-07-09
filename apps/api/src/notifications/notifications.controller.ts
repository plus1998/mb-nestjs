import { Controller, Get, Param, Patch, Query, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { SessionGuard } from "../common/guards/session.guard";
import type { SessionUser } from "../common/types/session";
import { NotificationsService } from "./notifications.service";

@UseGuards(SessionGuard)
@Controller("notifications")
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  list(@CurrentUser() current: SessionUser, @Query() query: { page?: number; limit?: number }) {
    return this.notificationsService.list(current, query);
  }

  @Get("unread-count")
  unreadCount(@CurrentUser() current: SessionUser) {
    return this.notificationsService.unreadCount(current);
  }

  @Patch(":id/read")
  markRead(@CurrentUser() current: SessionUser, @Param("id") id: string) {
    return this.notificationsService.markRead(current, id);
  }

  @Patch("read-all")
  markAllRead(@CurrentUser() current: SessionUser) {
    return this.notificationsService.markAllRead(current);
  }
}
