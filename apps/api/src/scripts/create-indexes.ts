import "reflect-metadata";
import { createConnection } from "mongoose";
import {
  AnnouncementDelivery,
  AnnouncementDeliverySchema,
} from "../announcements/schemas/announcement-delivery.schema";
import {
  Announcement,
  AnnouncementSchema,
} from "../announcements/schemas/announcement.schema";
import configuration from "../config/configuration";
import {
  Notification,
  NotificationSchema,
} from "../notifications/schemas/notification.schema";
import {
  TenantSetting,
  TenantSettingSchema,
} from "../settings/schemas/tenant-setting.schema";
import { Tenant, TenantSchema } from "../tenants/schemas/tenant.schema";
import { User, UserSchema } from "../users/schemas/user.schema";

async function main() {
  const config = configuration();
  const connection = await createConnection(config.mongo.uri, {
    maxPoolSize: config.mongo.maxPoolSize,
    minPoolSize: config.mongo.minPoolSize,
    autoIndex: false,
  }).asPromise();

  try {
    const userModel = connection.model(User.name, UserSchema);
    const migration = await userModel.updateMany(
      { authVersion: { $exists: false } },
      { $set: { authVersion: 0 } },
    );
    console.log(
      `[db:indexes] initialized authVersion for ${migration.modifiedCount} users`,
    );

    const models = [
      connection.model(Tenant.name, TenantSchema),
      userModel,
      connection.model(TenantSetting.name, TenantSettingSchema),
      connection.model(Announcement.name, AnnouncementSchema),
      connection.model(AnnouncementDelivery.name, AnnouncementDeliverySchema),
      connection.model(Notification.name, NotificationSchema),
    ];

    for (const model of models) {
      await model.createIndexes();
      const indexes = await model.collection.indexes();
      console.log(
        `[db:indexes] ${model.collection.collectionName}: ${indexes.length} indexes ready`,
      );
    }
  } finally {
    await connection.close();
  }
}

main().catch((error) => {
  console.error("[db:indexes] failed", error);
  process.exitCode = 1;
});
