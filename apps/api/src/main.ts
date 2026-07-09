import "reflect-metadata";
import { Logger, ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import compression from "compression";
import cookieParser from "cookie-parser";
import session from "express-session";
import helmet from "helmet";
import { RedisStore } from "connect-redis";
import type { RedisClientType } from "redis";
import { AppModule } from "./app.module";
import type { AppConfiguration } from "./config/configuration";
import { REDIS_CLIENT } from "./redis/redis.module";
import { mountBullBoard } from "./queues/bull-board";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const logger = new Logger("Bootstrap");
  const configService = app.get(ConfigService<AppConfiguration>);

  const corsOrigins = configService.getOrThrow("app.corsOrigins", { infer: true });
  app.enableCors({
    origin: corsOrigins.length ? corsOrigins : true,
    credentials: true,
  });

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(compression());
  app.use(cookieParser());

  const redis = app.get<RedisClientType>(REDIS_CLIENT);
  const sessionConfig = configService.getOrThrow("session", { infer: true });

  app.use(
    session({
      name: sessionConfig.name,
      secret: sessionConfig.secret,
      resave: false,
      saveUninitialized: false,
      rolling: true,
      store: new RedisStore({
        client: redis,
        prefix: `${sessionConfig.name}:`,
        ttl: sessionConfig.ttlSeconds,
      }),
      cookie: {
        httpOnly: true,
        secure: sessionConfig.cookieSecure,
        sameSite: sessionConfig.sameSite,
        maxAge: sessionConfig.ttlSeconds * 1000,
      },
    }),
  );

  app.setGlobalPrefix("api");
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidUnknownValues: false,
    }),
  );

  mountBullBoard(app);
  app.enableShutdownHooks();

  const port = configService.getOrThrow("app.port", { infer: true });
  await app.listen(port);
  logger.log(`listening on http://localhost:${port}`);
}

bootstrap().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exit(1);
});
