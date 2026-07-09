import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { TenantSetting, TenantSettingSchema } from "./schemas/tenant-setting.schema";
import { SettingsController } from "./settings.controller";
import { SettingsService } from "./settings.service";

@Module({
  imports: [MongooseModule.forFeature([{ name: TenantSetting.name, schema: TenantSettingSchema }])],
  controllers: [SettingsController],
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsModule {}
