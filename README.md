# MB Admin

Pnpm workspaces + NestJS + MongoDB replica set + Redis session cookie + React + BullMQ + Bull Board 的多租户后台管理模板。

## 功能

- 用户名和密码注册、登录、退出，不使用 JWT。
- Redis 存储 session，浏览器只保存 session cookie。
- 注册时创建租户，第一个用户为租户管理员；所有业务数据按 `tenantId` 隔离。
- 后端托管前端静态文件，生产环境一个端口启动。
- BullMQ 公告投递队列示例，BullMQ 定时清理已读通知示例。
- Bull Board 挂载在应用端口 `/queues`，仅管理员 session 可访问。
- Redis 支持配置 DB，BullMQ 支持配置 prefix。
- MongoDB 连接支持 replica set。

## 本地启动

```bash
pnpm install
pnpm mongo:keyfile
cp .env.example .env
docker compose up -d
pnpm dev
```

前端开发地址：`http://localhost:5173`
后端地址：`http://localhost:3000`
Bull Board：`http://localhost:3000/queues`

第一次打开页面选择“注册租户”，填写租户标识、租户名称、用户名和密码。

`docker/mongo-keyfile` 是本地 MongoDB 副本集认证密钥，不会提交到 Git。首次本地启动前运行 `pnpm mongo:keyfile` 生成它。

## 构建

```bash
pnpm build
pnpm start
```

`pnpm build` 会先构建 NestJS 和 React，然后把 `apps/web/dist` 复制到 `apps/api/public`，由后端托管管理页面。

## 部署

本模板按“本地构建，服务器只安装生产依赖和跑 PM2”的方式组织。

```bash
pnpm install
pnpm run publish user@example.com /home/mb-admin
```

服务器上首次部署：

```bash
cd /home/mb-admin
cp .env.example .env
pnpm install --prod --frozen-lockfile
pm2 start ecosystem.config.cjs
pm2 save
```

服务器必须自行配置 `.env`，不要从本地同步真实密钥。`pnpm run publish` 会在本地构建后同步 `.release/mb-admin`，同步时保留服务器上的 `.env` 和 `node_modules`，然后在远端执行 `pnpm install --prod --frozen-lockfile`，最后对 PM2 执行 reload；首次部署时会自动 start。PM2 使用 `cluster` 和 `instances: "max"` 多进程启动；Redis session 使多进程共享登录态。每个进程都会启动 BullMQ worker，BullMQ 会通过 Redis 协调任务消费。

## MongoDB replica set

本地 `docker-compose.yml` 使用单节点 replica set `rs0`。生产环境请把 `MONGO_HOSTS` 配成副本集成员列表，例如：

```dotenv
MONGO_HOSTS=mongo-1:27017,mongo-2:27017,mongo-3:27017
MONGO_REPLICA_SET=rs0
MONGO_DIRECT_CONNECTION=false
```

连接池参数默认留空，使用 MongoDB driver 默认值。若生产负载明确需要调整，再设置 `MONGO_MAX_POOL_SIZE` 和 `MONGO_MIN_POOL_SIZE`，并监控连接数、等待队列和查询耗时。
