import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { objectId } from "../common/types/api";
import type { SessionUser } from "../common/types/session";
import { TenantSetting, TenantSettingDocument } from "./schemas/tenant-setting.schema";
import { UpdateTenantSettingDto } from "./dto";

@Injectable()
export class SettingsService {
  constructor(
    @InjectModel(TenantSetting.name)
    private readonly tenantSettingModel: Model<TenantSettingDocument>,
  ) {}

  async get(current: SessionUser) {
    const setting = await this.tenantSettingModel.findOneAndUpdate(
      { tenantId: objectId(current.tenantId) },
      { $setOnInsert: { tenantId: objectId(current.tenantId), displayName: current.tenantSlug } },
      { upsert: true, returnDocument: "after" },
    );
    return this.toPayload(setting);
  }

  async update(current: SessionUser, dto: UpdateTenantSettingDto) {
    const setting = await this.tenantSettingModel.findOneAndUpdate(
      { tenantId: objectId(current.tenantId) },
      { $set: dto },
      { upsert: true, returnDocument: "after" },
    );
    return this.toPayload(setting);
  }

  private toPayload(setting: TenantSettingDocument) {
    return {
      displayName: setting.displayName,
      primaryColor: setting.primaryColor,
      allowUserSelfProfile: setting.allowUserSelfProfile,
      feishuNotifyEnabled: setting.feishuNotifyEnabled,
    };
  }
}
