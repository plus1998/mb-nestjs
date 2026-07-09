import { Body, Controller, Get, Patch, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { AdminGuard } from "../common/guards/admin.guard";
import { SessionGuard } from "../common/guards/session.guard";
import type { SessionUser } from "../common/types/session";
import { UpdateTenantSettingDto } from "./dto";
import { SettingsService } from "./settings.service";

@UseGuards(SessionGuard)
@Controller("settings")
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  get(@CurrentUser() current: SessionUser) {
    return this.settingsService.get(current);
  }

  @Patch()
  @UseGuards(AdminGuard)
  update(@CurrentUser() current: SessionUser, @Body() dto: UpdateTenantSettingDto) {
    return this.settingsService.update(current, dto);
  }
}
