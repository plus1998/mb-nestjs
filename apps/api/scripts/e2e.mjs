import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { MongoClient } from "mongodb";
import { createClient } from "redis";

const apiRoot = resolve(import.meta.dirname, "..");
const workspaceRoot = resolve(apiRoot, "../..");
const runId = `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
const mongoDb = `mb_admin_e2e_${runId.replaceAll("-", "_")}`;
const tenantSlug = `e2e-${runId}`.slice(0, 40).replace(/-$/, "0");
const sessionName = `mb.e2e.${runId}.sid`;
const bullPrefix = `mb-admin-e2e-${runId}`;
const redisSessionDb = 14;
const redisBullDb = 15;
const opsUsername = "e2e-operator";
const opsPassword = `e2e-operator-password-${runId}`;
const adminPassword = "AdminPass!2026";
const memberPassword = "MemberPass!2026";
const resetPassword = "ResetPass!2026";
const port = await freePort();
const baseUrl = `http://127.0.0.1:${port}`;
const childLogs = [];
let child;
let gracefulExitVerified = false;

class CookieJar {
  #cookies = new Map();

  update(response) {
    const values = response.headers.getSetCookie?.() || [];
    for (const header of values) {
      const [pair] = header.split(";", 1);
      const separator = pair.indexOf("=");
      if (separator < 1) continue;
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      if (value) this.#cookies.set(name, value);
      else this.#cookies.delete(name);
    }
  }

  header() {
    return [...this.#cookies.entries()]
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
  }
}

async function request(path, options = {}) {
  const { jar, expectedStatus, body, headers = {}, ...fetchOptions } = options;
  const requestHeaders = new Headers(headers);
  if (body !== undefined) {
    requestHeaders.set("content-type", "application/json");
  }
  const cookie = jar?.header();
  if (cookie) requestHeaders.set("cookie", cookie);

  const response = await fetch(`${baseUrl}${path}`, {
    ...fetchOptions,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  jar?.update(response);
  const text = await response.text();
  let payload = text;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      // Bull Board 和静态 HTML 返回文本。
    }
  }
  if (expectedStatus === undefined) {
    assert.ok(
      response.ok,
      `${fetchOptions.method || "GET"} ${path} 期望 2xx，实际 ${response.status}: ${text.slice(0, 800)}`,
    );
  } else {
    assert.equal(
      response.status,
      expectedStatus,
      `${fetchOptions.method || "GET"} ${path} 期望 ${expectedStatus}，实际 ${response.status}: ${text.slice(0, 800)}`,
    );
  }
  return { response, payload, text };
}

async function waitForReady(timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    if (child?.exitCode !== null) {
      throw new Error(`API 在就绪前退出，退出码 ${child.exitCode}`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.status === 200) return response.json();
      lastError = new Error(`health 返回 ${response.status}: ${await response.text()}`);
    } catch (error) {
      lastError = error;
    }
    await delay(250);
  }
  throw new Error(`等待 API 就绪超时: ${lastError?.message || lastError}`);
}

async function poll(check, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  let lastValue;
  while (Date.now() < deadline) {
    lastValue = await check();
    if (lastValue) return lastValue;
    await delay(200);
  }
  throw new Error(`轮询超时，最后结果: ${JSON.stringify(lastValue)}`);
}

async function cleanupInfrastructure() {
  const mongo = new MongoClient(
    "mongodb://root:change-me@127.0.0.1:27017/?authSource=admin&replicaSet=rs0&directConnection=true",
  );
  const sessionRedis = createClient({
    url: `redis://127.0.0.1:6379/${redisSessionDb}`,
  });
  const bullRedis = createClient({ url: `redis://127.0.0.1:6379/${redisBullDb}` });

  const failures = [];
  try {
    await mongo.connect();
    await mongo.db(mongoDb).dropDatabase();
  } catch (error) {
    failures.push(`MongoDB 清理失败: ${error.message}`);
  } finally {
    await mongo.close().catch(() => {});
  }

  for (const [name, client] of [
    ["session Redis", sessionRedis],
    ["BullMQ Redis", bullRedis],
  ]) {
    try {
      await client.connect();
      await client.flushDb();
    } catch (error) {
      failures.push(`${name} 清理失败: ${error.message}`);
    } finally {
      if (client.isOpen) await client.quit().catch(() => client.disconnect());
    }
  }

  if (failures.length) throw new Error(failures.join("\n"));
}

async function terminateChild() {
  if (!child || child.exitCode !== null || child.signalCode) return;
  child.kill("SIGTERM");
  const result = await Promise.race([
    new Promise((resolveExit) =>
      child.once("exit", (code, signal) => resolveExit({ code, signal })),
    ),
    delay(10_000).then(() => ({ timeout: true })),
  ]);
  if (result.timeout) {
    child.kill("SIGKILL");
    throw new Error("API 收到 SIGTERM 后 10 秒内未退出");
  }
  assert.ok(
    result.code === 0 || result.signal === "SIGTERM",
    `API 未正常退出: ${JSON.stringify(result)}`,
  );
  gracefulExitVerified = true;
}

async function main() {
  await cleanupInfrastructure();

  child = spawn(process.execPath, ["dist/main.js"], {
    cwd: apiRoot,
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(port),
      APP_NAME: "MB Admin E2E",
      STATIC_ROOT: resolve(apiRoot, "public"),
      CORS_ORIGINS: "",
      TRUST_PROXY: "false",
      SESSION_NAME: sessionName,
      SESSION_SECRET: `e2e-session-secret-${runId}-minimum-32-characters`,
      SESSION_TTL_SECONDS: "3600",
      COOKIE_SECURE: "false",
      COOKIE_SAME_SITE: "lax",
      MONGO_HOSTS: "127.0.0.1:27017",
      MONGO_DB: mongoDb,
      MONGO_USER: "root",
      MONGO_PASSWORD: "change-me",
      MONGO_AUTH_SOURCE: "admin",
      MONGO_REPLICA_SET: "rs0",
      MONGO_DIRECT_CONNECTION: "true",
      REDIS_HOST: "127.0.0.1",
      REDIS_PORT: "6379",
      REDIS_PASSWORD: "",
      REDIS_DB: String(redisSessionDb),
      BULL_REDIS_HOST: "127.0.0.1",
      BULL_REDIS_PORT: "6379",
      BULL_REDIS_PASSWORD: "",
      BULL_REDIS_DB: String(redisBullDb),
      BULLMQ_PREFIX: bullPrefix,
      BULL_BOARD_ENABLED: "true",
      BULL_BOARD_PATH: "/queues",
      BULL_BOARD_USERNAME: opsUsername,
      BULL_BOARD_PASSWORD: opsPassword,
      NOTIFICATION_CLEANUP_CRON: "0 0 1 1 *",
      NOTIFICATION_CLEANUP_DAYS: "30",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", (chunk) => {
      childLogs.push(chunk);
      if (childLogs.join("").length > 1_000_000) childLogs.shift();
    });
  }

  const health = await waitForReady();
  assert.equal(health.ok, true);
  for (const dependency of [
    "mongo",
    "redis",
    "announcementQueue",
    "cleanupQueue",
    "staticAssets",
  ]) {
    assert.equal(health.dependencies[dependency], "up");
  }

  const home = await request("/");
  assert.match(home.response.headers.get("content-type") || "", /text\/html/);
  assert.match(home.text, /<div id="root"><\/div>/);

  await request("/queues", { expectedStatus: 401 });
  const board = await request("/queues", {
    headers: {
      authorization: `Basic ${Buffer.from(`${opsUsername}:${opsPassword}`).toString("base64")}`,
    },
  });
  assert.match(board.text, /Bull/i);

  const admin = new CookieJar();
  const member = new CookieJar();
  const register = await request("/api/auth/register", {
    method: "POST",
    jar: admin,
    body: {
      tenantName: `E2E Tenant ${runId}`,
      tenantSlug,
      username: "admin_e2e",
      password: adminPassword,
    },
  });
  assert.equal(register.payload.user.role, "admin");
  assert.ok(admin.header().includes(`${sessionName}=`));

  const me = await request("/api/auth/me", { jar: admin });
  assert.equal(me.payload.user.username, "admin_e2e");

  const created = await request("/api/users", {
    method: "POST",
    jar: admin,
    body: {
      username: "member_e2e",
      password: memberPassword,
      role: "user",
      nickname: "E2E Member",
    },
  });
  const memberId = created.payload.id;
  assert.ok(memberId);

  await request(`/api/users/${register.payload.user.id}/role`, {
    method: "PATCH",
    jar: admin,
    expectedStatus: 403,
    body: { role: "user" },
  });
  await request("/api/notifications?page=abc&limit=-1", {
    jar: admin,
    expectedStatus: 400,
  });
  await request("/api/users/not-a-mongo-id/status", {
    method: "PATCH",
    jar: admin,
    expectedStatus: 400,
    body: { status: "disabled" },
  });

  await request("/api/auth/login", {
    method: "POST",
    jar: member,
    body: {
      tenantSlug,
      username: "member_e2e",
      password: memberPassword,
    },
  });
  const memberProfile = await request("/api/profile", { jar: member });
  assert.equal(memberProfile.payload.id, memberId);

  const currentSettings = await request("/api/settings", { jar: admin });
  await request("/api/settings", {
    method: "PATCH",
    jar: admin,
    body: {
      displayName: currentSettings.payload.displayName,
      primaryColor: currentSettings.payload.primaryColor,
      allowUserSelfProfile: false,
      feishuNotifyEnabled: false,
    },
  });
  await request("/api/profile", {
    method: "PATCH",
    jar: member,
    expectedStatus: 403,
    body: { nickname: "Should Fail", avatar: "" },
  });

  await request(`/api/users/${memberId}/password`, {
    method: "PATCH",
    jar: admin,
    body: { password: resetPassword },
  });
  await request("/api/profile", { jar: member, expectedStatus: 401 });

  const announcement = await request("/api/announcements", {
    method: "POST",
    jar: admin,
    body: {
      title: `E2E announcement ${runId}`,
      content: "E2E delivery content",
      audience: "selected",
      targetUserIds: [register.payload.user.id],
    },
  });
  const announcementId = announcement.payload.id;
  await request(`/api/announcements/${announcementId}/publish`, {
    method: "POST",
    jar: admin,
  });

  const notifications = await poll(async () => {
    const result = await request("/api/notifications?page=1&limit=20", {
      jar: admin,
    });
    const matches = result.payload.items.filter(
      (item) => item.sourceId === announcementId,
    );
    return matches.length === 1 ? result.payload : undefined;
  });
  assert.equal(
    notifications.items.filter((item) => item.sourceId === announcementId).length,
    1,
  );

  await request(`/api/announcements/${announcementId}/publish`, {
    method: "POST",
    jar: admin,
  });
  await request(`/api/announcements/${announcementId}/enqueue-undelivered`, {
    method: "POST",
    jar: admin,
  });
  await delay(500);
  const afterRetry = await request("/api/notifications?page=1&limit=20", {
    jar: admin,
  });
  assert.equal(
    afterRetry.payload.items.filter((item) => item.sourceId === announcementId)
      .length,
    1,
    "重复发布或补投生成了重复通知",
  );

  await request("/api/auth/logout", { method: "POST", jar: admin });
  await request("/api/profile", { jar: admin, expectedStatus: 401 });

  await terminateChild();
  console.log(
    `[e2e] 通过：health、静态资源、Bull Board 运维认证、session 撤销、DTO 校验、设置授权、公告幂等投递、优雅退出（端口 ${port}）`,
  );
}

try {
  await main();
} catch (error) {
  console.error("[e2e] 失败:", error);
  console.error("\n--- API 子进程日志 ---\n" + childLogs.join(""));
  process.exitCode = 1;
} finally {
  if (child && child.exitCode === null && !child.signalCode) {
    child.kill("SIGKILL");
    await new Promise((resolveExit) => child.once("exit", resolveExit));
  }
  try {
    await cleanupInfrastructure();
  } catch (error) {
    console.error("[e2e] 测试资源清理失败:", error);
    process.exitCode = 1;
  }
  if (!gracefulExitVerified && process.exitCode !== 1) {
    console.error("[e2e] 未验证 SIGTERM 优雅退出");
    process.exitCode = 1;
  }
}

async function freePort() {
  const server = net.createServer();
  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const selected = address.port;
  await new Promise((resolveClose, reject) =>
    server.close((error) => (error ? reject(error) : resolveClose())),
  );
  return selected;
}
