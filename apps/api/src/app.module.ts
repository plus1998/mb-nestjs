import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { MongooseModule } from "@nestjs/mongoose";
import { ServeStaticModule } from "@nestjs/serve-static";
import { join } from "node:path";
import configuration, { AppConfiguration } from "./config/configuration";
import { RedisModule } from "./redis/redis.module";
import { CommonModule } from "./common/common.module";
import { AuthModule } from "./auth/auth.module";
import { UsersModule } from "./users/users.module";
import { SettingsModule } from "./settings/settings.module";
import { NotificationsModule } from "./notifications/notifications.module";
import { AnnouncementsModule } from "./announcements/announcements.module";
import { QueuesModule } from "./queues/queues.module";
import { DashboardModule } from "./dashboard/dashboard.module";
import { HealthController } from "./health.controller";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: [
        join(process.cwd(), ".env"),
        join(process.cwd(), "../.env"),
        join(process.cwd(), "../../.env"),
      ],
      load: [configuration],
    }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfiguration>) => {
        const mongo = configService.getOrThrow("mongo", { infer: true });
        return {
          uri: mongo.uri,
          maxPoolSize: mongo.maxPoolSize,
          minPoolSize: mongo.minPoolSize,
          autoIndex: configService.getOrThrow("app.nodeEnv", { infer: true }) !== "production",
        };
      },
    }),
    ServeStaticModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfiguration>) => [
        {
          rootPath: configService.getOrThrow("app.staticRoot", { infer: true }),
          exclude: ["/api{/*path}", "/queues{/*path}"],
        },
      ],
    }),
    RedisModule,
    CommonModule,
    QueuesModule,
    AuthModule,
    UsersModule,
    SettingsModule,
    NotificationsModule,
    AnnouncementsModule,
    DashboardModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
