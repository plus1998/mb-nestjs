import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { HydratedDocument } from "mongoose";

export type TenantDocument = HydratedDocument<Tenant>;

@Schema({
  collection: "tenants",
  timestamps: true,
  versionKey: false,
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
})
export class Tenant {
  @Prop({ required: true, trim: true, maxlength: 80 })
  name: string;

  @Prop({ required: true, trim: true, lowercase: true, unique: true, index: true })
  slug: string;

  @Prop({ default: "active", enum: ["active", "disabled"] })
  status: "active" | "disabled";
}

export const TenantSchema = SchemaFactory.createForClass(Tenant);
