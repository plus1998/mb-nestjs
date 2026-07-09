import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { HydratedDocument, Types } from "mongoose";

export type AnnouncementDeliveryStatus = "pending" | "delivered" | "failed";
export type AnnouncementDeliveryDocument = HydratedDocument<AnnouncementDelivery>;

@Schema({
  collection: "announcement_deliveries",
  timestamps: true,
  versionKey: false,
})
export class AnnouncementDelivery {
  @Prop({ type: Types.ObjectId, required: true, index: true })
  tenantId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, index: true })
  announcementId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, index: true })
  userId: Types.ObjectId;

  @Prop({ default: "pending", enum: ["pending", "delivered", "failed"], index: true })
  status: AnnouncementDeliveryStatus;

  @Prop()
  error?: string;

  @Prop()
  deliveredAt?: Date;
}

export const AnnouncementDeliverySchema = SchemaFactory.createForClass(AnnouncementDelivery);

AnnouncementDeliverySchema.index({ tenantId: 1, announcementId: 1, userId: 1 }, { unique: true });
AnnouncementDeliverySchema.index({ tenantId: 1, announcementId: 1, status: 1 });
