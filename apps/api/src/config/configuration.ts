import { join, isAbsolute } from "node:path";

export type SameSite = "lax" | "strict" | "none";

type RedisConfig = {
  host: string;
  port: number;
  password?: string;
  db: number;
};

function optional(name: string) {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

function required(name: string) {
  const value = optional(name);
  if (!value) {
    throw new Error(`[config] Missing required environment variable: ${name}`);
  }
  return value;
}

function numberValue(name: string, fallback?: number) {
  const raw = optional(name);
  if (!raw) {
    if (fallback === undefined) {
      throw new Error(`[config] Missing required integer environment variable: ${name}`);
    }
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value)) {
    throw new Error(`[config] Environment variable ${name} must be an integer`);
  }
  return value;
}

function optionalNumber(name: string) {
  const raw = optional(name);
  if (!raw) return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value)) {
    throw new Error(`[config] Environment variable ${name} must be an integer`);
  }
  return value;
}

function booleanValue(name: string, fallback: boolean) {
  const raw = optional(name);
  if (!raw) return fallback;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new Error(`[config] Environment variable ${name} must be true or false`);
}

function sameSiteValue(name: string): SameSite {
  const raw = (optional(name) || "lax").toLowerCase();
  if (raw === "lax" || raw === "strict" || raw === "none") {
    return raw;
  }
  throw new Error(`[config] Environment variable ${name} must be lax, strict, or none`);
}

function redis(prefix: "REDIS" | "BULL_REDIS"): RedisConfig {
  return {
    host: required(`${prefix}_HOST`),
    port: numberValue(`${prefix}_PORT`),
    password: optional(`${prefix}_PASSWORD`),
    db: numberValue(`${prefix}_DB`),
  };
}

function buildMongoUri() {
  const hosts = required("MONGO_HOSTS");
  const database = required("MONGO_DB");
  const user = optional("MONGO_USER");
  const password = optional("MONGO_PASSWORD");
  const authSource = optional("MONGO_AUTH_SOURCE");
  const replicaSet = optional("MONGO_REPLICA_SET");
  const directConnection = optional("MONGO_DIRECT_CONNECTION");

  const credentials =
    user && password ? `${encodeURIComponent(user)}:${encodeURIComponent(password)}@` : "";
  const params = new URLSearchParams();
  if (authSource) params.set("authSource", authSource);
  if (replicaSet) params.set("replicaSet", replicaSet);
  if (directConnection) params.set("directConnection", directConnection);

  const query = params.toString();
  return `mongodb://${credentials}${hosts}/${database}${query ? `?${query}` : ""}`;
}

const configuration = () => {
  const staticRoot = optional("STATIC_ROOT") || "public";

  return {
    app: {
      name: optional("APP_NAME") || "MB Admin",
      nodeEnv: optional("NODE_ENV") || "development",
      port: numberValue("PORT", 3000),
      corsOrigins: (optional("CORS_ORIGINS") || "")
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
      staticRoot: isAbsolute(staticRoot) ? staticRoot : join(process.cwd(), staticRoot),
    },
    session: {
      name: optional("SESSION_NAME") || "mb.sid",
      secret: required("SESSION_SECRET"),
      ttlSeconds: numberValue("SESSION_TTL_SECONDS", 60 * 60 * 24 * 7),
      cookieSecure: booleanValue("COOKIE_SECURE", false),
      sameSite: sameSiteValue("COOKIE_SAME_SITE"),
    },
    mongo: {
      uri: buildMongoUri(),
      maxPoolSize: optionalNumber("MONGO_MAX_POOL_SIZE"),
      minPoolSize: optionalNumber("MONGO_MIN_POOL_SIZE"),
    },
    redis: redis("REDIS"),
    bullmq: {
      redis: redis("BULL_REDIS"),
      prefix: optional("BULLMQ_PREFIX") || "mb-admin",
      cleanupCron: optional("NOTIFICATION_CLEANUP_CRON") || "0 3 * * *",
      cleanupDays: numberValue("NOTIFICATION_CLEANUP_DAYS", 30),
    },
    bullBoard: {
      enabled: booleanValue("BULL_BOARD_ENABLED", true),
      path: optional("BULL_BOARD_PATH") || "/queues",
    },
  };
};

export default configuration;

export type AppConfiguration = ReturnType<typeof configuration>;
