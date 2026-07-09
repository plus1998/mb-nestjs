import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { HydratedDocument, Types } from "mongoose";

export type AnnouncementStatus = "draft" | "published";
export type AnnouncementAudience = "all" | "selected";
export type AnnouncementDocument = HydratedDocument<Announcement>;

@Schema({
  collection: "announcements",
  timestamps: true,
  versionKey: false,
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
})
export class Announcement {
  @Prop({ type: Types.ObjectId, required: true, index: true })
  tenantId: Types.ObjectId;

  @Prop({ required: true, trim: true, maxlength: 120 })
  title: string;

  @Prop({ required: true, trim: true, maxlength: 4000 })
  content: string;

  @Prop({ default: "draft", enum: ["draft", "published"], index: true })
  status: AnnouncementStatus;

  @Prop({ default: "all", enum: ["all", "selected"] })
  audience: AnnouncementAudience;

  @Prop({ type: [Types.ObjectId], default: [] })
  targetUserIds: Types.ObjectId[];

  @Prop({ default: 0 })
  recipientCount: number;

  @Prop()
  publishedAt?: Date;

  createdAt: Date;
  updatedAt: Date;
}

export const AnnouncementSchema = SchemaFactory.createForClass(Announcement);

AnnouncementSchema.index({ tenantId: 1, status: 1, createdAt: -1 });
