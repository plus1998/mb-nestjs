import { Global, Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createClient } from "redis";
import type { AppConfiguration } from "../config/configuration";

export const REDIS_CLIENT = Symbol("REDIS_CLIENT");

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: async (configService: ConfigService<AppConfiguration>) => {
        const redis = configService.getOrThrow("redis", { infer: true });
        const client = createClient({
          database: redis.db,
          password: redis.password,
          socket: {
            host: redis.host,
            port: redis.port,
          },
        });
        await client.connect();
        return client;
      },
    },
  ],
  exports: [REDIS_CLIENT],
})
export class RedisModule {}
