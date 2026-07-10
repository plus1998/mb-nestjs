import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { HydratedDocument, Types } from "mongoose";

export type UserRole = "admin" | "user";
export type UserStatus = "active" | "disabled";
export type UserDocument = HydratedDocument<User>;

@Schema({
  collection: "users",
  timestamps: true,
  versionKey: false,
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
})
export class User {
  @Prop({ type: Types.ObjectId, required: true, index: true })
  tenantId: Types.ObjectId;

  @Prop({ required: true, trim: true, lowercase: true })
  username: string;

  @Prop({ required: true, select: false })
  passwordHash: string;

  @Prop({ default: "user", enum: ["admin", "user"] })
  role: UserRole;

  @Prop({ default: "active", enum: ["active", "disabled"], index: true })
  status: UserStatus;

  @Prop({ default: 0, min: 0 })
  authVersion: number;

  @Prop({ type: { nickname: String, avatar: String }, default: {} })
  profile: {
    nickname?: string;
    avatar?: string;
  };

  createdAt: Date;
  updatedAt: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);

UserSchema.index({ tenantId: 1, username: 1 }, { unique: true });
UserSchema.index({ tenantId: 1, role: 1 });
