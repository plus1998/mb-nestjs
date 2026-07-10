import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { HydratedDocument, Types } from "mongoose";

export type NotificationDocument = HydratedDocument<Notification>;

@Schema({
  collection: "notifications",
  timestamps: true,
  versionKey: false,
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
})
export class Notification {
  @Prop({ type: Types.ObjectId, required: true, index: true })
  tenantId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, index: true })
  userId: Types.ObjectId;

  @Prop({ required: true, trim: true, maxlength: 120 })
  title: string;

  @Prop({ required: true, trim: true, maxlength: 4000 })
  content: string;

  @Prop({ default: "system", enum: ["system", "announcement"] })
  type: "system" | "announcement";

  @Prop({ type: Types.ObjectId })
  sourceId?: Types.ObjectId;

  @Prop()
  readAt?: Date;

  createdAt: Date;
  updatedAt: Date;
}

export const NotificationSchema = SchemaFactory.createForClass(Notification);

NotificationSchema.index({ tenantId: 1, userId: 1, createdAt: -1 });
NotificationSchema.index({ tenantId: 1, userId: 1, readAt: 1 });
NotificationSchema.index(
  { tenantId: 1, userId: 1, type: 1, sourceId: 1 },
  {
    unique: true,
    name: "uniq_announcement_notification_source",
    partialFilterExpression: { type: "announcement" },
  },
);
