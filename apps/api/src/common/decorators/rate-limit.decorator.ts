import { SetMetadata } from "@nestjs/common";

export const RATE_LIMIT_METADATA = "rate-limit";

export type RateLimitPolicy = {
  name: string;
  limit: number;
  windowSeconds: number;
  account?: {
    fields: string[];
    limit: number;
  };
};

export const RateLimit = (policy: RateLimitPolicy) =>
  SetMetadata(RATE_LIMIT_METADATA, policy);
