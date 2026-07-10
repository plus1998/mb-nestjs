import "reflect-metadata";
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";

const packageRoot = resolve(import.meta.dirname, "..");
const configuration = (
  await import(
    pathToFileURL(resolve(packageRoot, "dist/config/configuration.js"))
  )
).default.default;
const { pagination } = await import(
  pathToFileURL(resolve(packageRoot, "dist/common/types/api.js"))
);
const { PaginationQueryDto } = await import(
  pathToFileURL(resolve(packageRoot, "dist/common/dto/pagination-query.dto.js"))
);
const { RegisterDto } = await import(
  pathToFileURL(resolve(packageRoot, "dist/auth/dto.js"))
);

const originalEnv = { ...process.env };

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
});

function setMinimumEnvironment() {
  Object.assign(process.env, {
    SESSION_SECRET: "local-development-secret",
    COOKIE_SECURE: "false",
    MONGO_HOSTS: "127.0.0.1:27017",
    MONGO_DB: "test",
    REDIS_HOST: "127.0.0.1",
    REDIS_PORT: "6379",
    REDIS_DB: "0",
    BULL_REDIS_HOST: "127.0.0.1",
    BULL_REDIS_PORT: "6379",
    BULL_REDIS_DB: "1",
    BULL_BOARD_ENABLED: "false",
  });
  delete process.env.MONGO_USER;
  delete process.env.MONGO_PASSWORD;
}

describe("configuration", () => {
  test("production rejects public placeholder secrets", () => {
    setMinimumEnvironment();
    Object.assign(process.env, {
      NODE_ENV: "production",
      SESSION_SECRET: "change-this-session-secret",
      COOKIE_SECURE: "true",
    });
    assert.throws(() => configuration(), /SESSION_SECRET/);
  });

  test("production requires secure cookies", () => {
    setMinimumEnvironment();
    Object.assign(process.env, {
      NODE_ENV: "production",
      SESSION_SECRET: "a-secure-random-session-secret-with-32-characters",
      COOKIE_SECURE: "false",
    });
    assert.throws(() => configuration(), /COOKIE_SECURE/);
  });

  test("relative static root is anchored to the API package, not process cwd", () => {
    setMinimumEnvironment();
    process.env.STATIC_ROOT = "public";
    assert.equal(configuration().app.staticRoot, resolve(packageRoot, "public"));
  });
});

describe("pagination", () => {
  test("defensively replaces NaN, Infinity and negative values", () => {
    assert.deepEqual(
      pagination({ page: Number.NaN, limit: Number.POSITIVE_INFINITY }),
      {
        page: 1,
        limit: 10,
        skip: 0,
      },
    );
    assert.deepEqual(pagination({ page: -2, limit: -1 }), {
      page: 1,
      limit: 10,
      skip: 0,
    });
  });

  test("DTO rejects invalid query values", async () => {
    const dto = plainToInstance(PaginationQueryDto, {
      page: "abc",
      limit: "-1",
    });
    const errors = await validate(dto);
    assert.equal(errors.length, 2);
  });
});

describe("password validation", () => {
  test("new bcrypt passwords over 72 UTF-8 bytes are rejected", async () => {
    const dto = plainToInstance(RegisterDto, {
      tenantName: "Test",
      tenantSlug: "test-tenant",
      username: "admin",
      password: "中".repeat(25),
    });
    const errors = await validate(dto);
    assert.ok(errors.some((error) => error.property === "password"));
  });
});
