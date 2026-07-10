import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { objectId } from "../common/types/api";
import type { SessionUser } from "../common/types/session";
import { UpdateTenantSettingDto } from "./dto";
import {
  TenantSetting,
  TenantSettingDocument,
} from "./schemas/tenant-setting.schema";

@Injectable()
export class SettingsService {
  constructor(
    @InjectModel(TenantSetting.name)
    private readonly tenantSettingModel: Model<TenantSettingDocument>,
  ) {}

  async get(current: SessionUser) {
    const setting = await this.tenantSettingModel.findOneAndUpdate(
      { tenantId: objectId(current.tenantId) },
      {
        $set: { feishuNotifyEnabled: false },
        $setOnInsert: {
          tenantId: objectId(current.tenantId),
          displayName: current.tenantSlug,
        },
      },
      { upsert: true, returnDocument: "after" },
    );
    return this.toPayload(setting);
  }

  async update(current: SessionUser, dto: UpdateTenantSettingDto) {
    const setting = await this.tenantSettingModel.findOneAndUpdate(
      { tenantId: objectId(current.tenantId) },
      { $set: { ...dto, feishuNotifyEnabled: false } },
      { upsert: true, returnDocument: "after" },
    );
    return this.toPayload(setting);
  }

  private toPayload(setting: TenantSettingDocument) {
    return {
      displayName: setting.displayName,
      primaryColor: setting.primaryColor,
      allowUserSelfProfile: setting.allowUserSelfProfile,
      feishuNotifyEnabled: false,
    };
  }
}
