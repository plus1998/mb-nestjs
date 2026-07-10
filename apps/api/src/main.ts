import "reflect-metadata";
import { Logger, ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import compression from "compression";
import cookieParser from "cookie-parser";
import type { Application, NextFunction, Request, Response } from "express";
import session from "express-session";
import helmet from "helmet";
import { RedisStore } from "connect-redis";
import type { RedisClientType } from "redis";
import { AppModule } from "./app.module";
import { MongooseValidationFilter } from "./common/filters/mongoose-validation.filter";
import type { AppConfiguration } from "./config/configuration";
import { mountBullBoard } from "./queues/bull-board";
import { REDIS_CLIENT } from "./redis/redis.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const logger = new Logger("Bootstrap");
  const configService = app.get(ConfigService<AppConfiguration>);
  const appConfig = configService.getOrThrow("app", { infer: true });
  const expressApp = app.getHttpAdapter().getInstance() as Application;

  expressApp.set("trust proxy", appConfig.trustProxy);
  app.enableCors({
    origin: appConfig.corsOrigins.length ? appConfig.corsOrigins : false,
    credentials: true,
  });
  app.use(createOriginGuard(appConfig.corsOrigins));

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
  app.useGlobalFilters(new MongooseValidationFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      forbidUnknownValues: true,
    }),
  );

  mountBullBoard(app);
  app.enableShutdownHooks();

  await app.listen(appConfig.port);
  logger.log(`listening on http://localhost:${appConfig.port}`);
}

function createOriginGuard(allowedOrigins: string[]) {
  const allowed = new Set(allowedOrigins);
  const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

  return (request: Request, response: Response, next: NextFunction) => {
    if (safeMethods.has(request.method)) {
      next();
      return;
    }

    const fetchSite = request.get("sec-fetch-site");
    const origin = request.get("origin");
    const host = request.get("host");
    const sameOrigin = host ? `${request.protocol}://${host}` : undefined;

    if (
      fetchSite === "cross-site" ||
      (origin && origin !== sameOrigin && !allowed.has(origin))
    ) {
      response.status(403).json({
        statusCode: 403,
        error: "Forbidden",
        message: "跨站请求已被拒绝",
      });
      return;
    }

    next();
  };
}

bootstrap().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exit(1);
});
