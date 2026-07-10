import { isAbsolute, resolve } from "node:path";

export type SameSite = "lax" | "strict" | "none";

type RedisConfig = {
  host: string;
  port: number;
  password?: string;
  db: number;
};

type NumberOptions = {
  min?: number;
  max?: number;
};

const PLACEHOLDER_SECRETS = new Set([
  "change-me",
  "change-this-session-secret",
  "replace-me",
  "replace-with-a-secure-secret",
  "change-me-for-local-only",
]);
const API_PACKAGE_ROOT = resolve(__dirname, "..", "..");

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

function validateNumber(name: string, value: number, options: NumberOptions) {
  if (!Number.isInteger(value)) {
    throw new Error(`[config] Environment variable ${name} must be an integer`);
  }
  if (options.min !== undefined && value < options.min) {
    throw new Error(
      `[config] Environment variable ${name} must be at least ${options.min}`,
    );
  }
  if (options.max !== undefined && value > options.max) {
    throw new Error(
      `[config] Environment variable ${name} must be at most ${options.max}`,
    );
  }
  return value;
}

function numberValue(
  name: string,
  fallback?: number,
  options: NumberOptions = {},
) {
  const raw = optional(name);
  if (!raw) {
    if (fallback === undefined) {
      throw new Error(
        `[config] Missing required integer environment variable: ${name}`,
      );
    }
    return validateNumber(name, fallback, options);
  }
  return validateNumber(name, Number(raw), options);
}

function optionalNumber(name: string, options: NumberOptions = {}) {
  const raw = optional(name);
  if (!raw) return undefined;
  return validateNumber(name, Number(raw), options);
}

function booleanValue(name: string, fallback: boolean) {
  const raw = optional(name);
  if (!raw) return fallback;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new Error(
    `[config] Environment variable ${name} must be true or false`,
  );
}

function trustProxyValue() {
  const raw = optional("TRUST_PROXY");
  if (!raw || raw === "false") return false;
  if (raw === "true") return true;
  return validateNumber("TRUST_PROXY", Number(raw), { min: 0 });
}

function sameSiteValue(name: string): SameSite {
  const raw = (optional(name) || "lax").toLowerCase();
  if (raw === "lax" || raw === "strict" || raw === "none") {
    return raw;
  }
  throw new Error(
    `[config] Environment variable ${name} must be lax, strict, or none`,
  );
}

function redis(prefix: "REDIS" | "BULL_REDIS"): RedisConfig {
  return {
    host: required(`${prefix}_HOST`),
    port: numberValue(`${prefix}_PORT`, undefined, { min: 1, max: 65535 }),
    password: optional(`${prefix}_PASSWORD`),
    db: numberValue(`${prefix}_DB`, undefined, { min: 0 }),
  };
}

function buildMongoConfig() {
  const hosts = required("MONGO_HOSTS");
  const database = required("MONGO_DB");
  const user = optional("MONGO_USER");
  const password = optional("MONGO_PASSWORD");
  const authSource = optional("MONGO_AUTH_SOURCE");
  const replicaSet = optional("MONGO_REPLICA_SET");
  const directConnection = optional("MONGO_DIRECT_CONNECTION");

  if (Boolean(user) !== Boolean(password)) {
    throw new Error(
      "[config] MONGO_USER and MONGO_PASSWORD must be configured together",
    );
  }
  if (
    directConnection &&
    directConnection !== "true" &&
    directConnection !== "false"
  ) {
    throw new Error("[config] MONGO_DIRECT_CONNECTION must be true or false");
  }

  const credentials =
    user && password
      ? `${encodeURIComponent(user)}:${encodeURIComponent(password)}@`
      : "";
  const params = new URLSearchParams();
  if (authSource) params.set("authSource", authSource);
  if (replicaSet) params.set("replicaSet", replicaSet);
  if (directConnection) params.set("directConnection", directConnection);

  const query = params.toString();
  return {
    uri: `mongodb://${credentials}${hosts}/${database}${query ? `?${query}` : ""}`,
    password,
  };
}

function assertProductionSafety(input: {
  nodeEnv: string;
  sessionSecret: string;
  cookieSecure: boolean;
  mongoPassword?: string;
  bullBoardEnabled: boolean;
  bullBoardPassword?: string;
}) {
  if (input.nodeEnv !== "production") return;

  if (
    input.sessionSecret.length < 32 ||
    PLACEHOLDER_SECRETS.has(input.sessionSecret.toLowerCase())
  ) {
    throw new Error(
      "[config] SESSION_SECRET must be a non-placeholder value of at least 32 characters",
    );
  }
  if (!input.cookieSecure) {
    throw new Error("[config] COOKIE_SECURE must be true in production");
  }
  if (
    input.mongoPassword &&
    PLACEHOLDER_SECRETS.has(input.mongoPassword.toLowerCase())
  ) {
    throw new Error(
      "[config] MONGO_PASSWORD must not use a public placeholder in production",
    );
  }
  if (
    input.bullBoardEnabled &&
    (!input.bullBoardPassword ||
      input.bullBoardPassword.length < 16 ||
      PLACEHOLDER_SECRETS.has(input.bullBoardPassword.toLowerCase()))
  ) {
    throw new Error(
      "[config] BULL_BOARD_PASSWORD must be a non-placeholder value of at least 16 characters in production",
    );
  }
}

const configuration = () => {
  const staticRoot = optional("STATIC_ROOT") || "public";
  const nodeEnv = optional("NODE_ENV") || "development";
  const sessionSecret = required("SESSION_SECRET");
  const cookieSecure = booleanValue("COOKIE_SECURE", false);
  const sameSite = sameSiteValue("COOKIE_SAME_SITE");
  const mongo = buildMongoConfig();
  const bullBoardEnabled = booleanValue("BULL_BOARD_ENABLED", false);
  const bullBoardUsername = optional("BULL_BOARD_USERNAME");
  const bullBoardPassword = optional("BULL_BOARD_PASSWORD");
  const maxPoolSize = optionalNumber("MONGO_MAX_POOL_SIZE", { min: 1 });
  const minPoolSize = optionalNumber("MONGO_MIN_POOL_SIZE", { min: 0 });

  if (sameSite === "none" && !cookieSecure) {
    throw new Error(
      "[config] COOKIE_SECURE must be true when COOKIE_SAME_SITE=none",
    );
  }
  if (
    maxPoolSize !== undefined &&
    minPoolSize !== undefined &&
    minPoolSize > maxPoolSize
  ) {
    throw new Error(
      "[config] MONGO_MIN_POOL_SIZE must not exceed MONGO_MAX_POOL_SIZE",
    );
  }
  if (bullBoardEnabled && (!bullBoardUsername || !bullBoardPassword)) {
    throw new Error(
      "[config] BULL_BOARD_USERNAME and BULL_BOARD_PASSWORD are required when Bull Board is enabled",
    );
  }

  assertProductionSafety({
    nodeEnv,
    sessionSecret,
    cookieSecure,
    mongoPassword: mongo.password,
    bullBoardEnabled,
    bullBoardPassword,
  });

  return {
    app: {
      name: optional("APP_NAME") || "MB Admin",
      nodeEnv,
      port: numberValue("PORT", 3000, { min: 1, max: 65535 }),
      trustProxy: trustProxyValue(),
      corsOrigins: (optional("CORS_ORIGINS") || "")
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
      staticRoot: isAbsolute(staticRoot)
        ? staticRoot
        : resolve(API_PACKAGE_ROOT, staticRoot),
    },
    session: {
      name: optional("SESSION_NAME") || "mb.sid",
      secret: sessionSecret,
      ttlSeconds: numberValue("SESSION_TTL_SECONDS", 60 * 60 * 24 * 7, {
        min: 60,
      }),
      cookieSecure,
      sameSite,
    },
    mongo: {
      uri: mongo.uri,
      maxPoolSize,
      minPoolSize,
    },
    redis: redis("REDIS"),
    bullmq: {
      redis: redis("BULL_REDIS"),
      prefix: optional("BULLMQ_PREFIX") || "mb-admin",
      cleanupCron: optional("NOTIFICATION_CLEANUP_CRON") || "0 3 * * *",
      cleanupDays: numberValue("NOTIFICATION_CLEANUP_DAYS", 30, { min: 1 }),
    },
    bullBoard: {
      enabled: bullBoardEnabled,
      path: optional("BULL_BOARD_PATH") || "/queues",
      username: bullBoardUsername,
      password: bullBoardPassword,
    },
  };
};

export default configuration;

export type AppConfiguration = ReturnType<typeof configuration>;
