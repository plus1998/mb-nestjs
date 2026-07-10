import { Global, Injectable, Module, OnApplicationShutdown } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createClient, RedisClientType } from "redis";
import type { AppConfiguration } from "../config/configuration";

export const REDIS_CLIENT = Symbol("REDIS_CLIENT");

@Injectable()
class RedisClientManager implements OnApplicationShutdown {
  private client?: RedisClientType;
  private connection?: Promise<RedisClientType>;

  constructor(private readonly configService: ConfigService<AppConfiguration>) {}

  connect() {
    if (!this.connection) {
      this.connection = this.createConnection();
    }
    return this.connection;
  }

  async onApplicationShutdown() {
    if (this.client?.isOpen) {
      await this.client.quit();
    }
  }

  private async createConnection() {
    const redis = this.configService.getOrThrow("redis", { infer: true });
    const client = createClient({
      database: redis.db,
      password: redis.password,
      socket: {
        host: redis.host,
        port: redis.port,
      },
    });
    await client.connect();
    this.client = client as RedisClientType;
    return this.client;
  }
}

@Global()
@Module({
  providers: [
    RedisClientManager,
    {
      provide: REDIS_CLIENT,
      inject: [RedisClientManager],
      useFactory: (manager: RedisClientManager) => manager.connect(),
    },
  ],
  exports: [REDIS_CLIENT],
})
export class RedisModule {}
