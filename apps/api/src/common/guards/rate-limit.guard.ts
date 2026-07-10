import { createHash } from "node:crypto";
import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request, Response } from "express";
import type { RedisClientType } from "redis";
import { REDIS_CLIENT } from "../../redis/redis.module";
import {
  RATE_LIMIT_METADATA,
  RateLimitPolicy,
} from "../decorators/rate-limit.decorator";

const INCREMENT_SCRIPT = `
  local current = redis.call("INCR", KEYS[1])
  if current == 1 then
    redis.call("EXPIRE", KEYS[1], ARGV[1])
  end
  return current
`;

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(REDIS_CLIENT) private readonly redis: RedisClientType,
  ) {}

  async canActivate(context: ExecutionContext) {
    const policy = this.reflector.getAllAndOverride<RateLimitPolicy>(
      RATE_LIMIT_METADATA,
      [context.getHandler(), context.getClass()],
    );
    if (!policy) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const ip = request.ip || request.socket.remoteAddress || "unknown";
    const checks = [
      { key: `rate-limit:${policy.name}:ip:${hash(ip)}`, limit: policy.limit },
    ];

    if (policy.account) {
      const identityFields = policy.account.fields.map((field) =>
        normalizeIdentityField(request.body?.[field]),
      );
      if (identityFields.every(Boolean)) {
        const identity = identityFields.join(":");
        checks.push({
          key: `rate-limit:${policy.name}:account:${hash(identity)}`,
          limit: policy.account.limit,
        });
      }
    }

    try {
      const counts = await Promise.all(
        checks.map(async (check) => ({
          ...check,
          count: Number(
            await this.redis.eval(INCREMENT_SCRIPT, {
              keys: [check.key],
              arguments: [String(policy.windowSeconds)],
            }),
          ),
        })),
      );

      if (counts.some((check) => check.count > check.limit)) {
        response.setHeader("Retry-After", String(policy.windowSeconds));
        throw new HttpException(
          "请求过于频繁，请稍后再试",
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException("认证限流服务暂不可用");
    }

    return true;
  }
}

function normalizeIdentityField(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
