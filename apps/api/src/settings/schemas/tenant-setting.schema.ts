import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { HydratedDocument, Types } from "mongoose";

export type TenantSettingDocument = HydratedDocument<TenantSetting>;

@Schema({
  collection: "tenant_settings",
  timestamps: true,
  versionKey: false,
})
export class TenantSetting {
  @Prop({ type: Types.ObjectId, required: true })
  tenantId: Types.ObjectId;

  @Prop({ default: "MB Admin" })
  displayName: string;

  @Prop({ default: "#0f766e" })
  primaryColor: string;

  @Prop({ default: true })
  allowUserSelfProfile: boolean;

  @Prop({ default: false })
  feishuNotifyEnabled: boolean;
}

export const TenantSettingSchema = SchemaFactory.createForClass(TenantSetting);

TenantSettingSchema.index({ tenantId: 1 }, { unique: true });
