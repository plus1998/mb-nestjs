import { Controller, Get, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { SessionGuard } from "../common/guards/session.guard";
import type { SessionUser } from "../common/types/session";
import { DashboardService } from "./dashboard.service";

@UseGuards(SessionGuard)
@Controller("dashboard")
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get("summary")
  summary(@CurrentUser() current: SessionUser) {
    return this.dashboardService.summary(current);
  }
}
