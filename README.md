# MB Admin

基于 pnpm workspace、NestJS、React、MongoDB、Redis 与 BullMQ 的多租户后台管理脚手架。后端使用 Redis session cookie，不使用 JWT；生产构建由 NestJS 同端口托管前端静态资源。

> 当前版本为 `0.1.0`。仓库已具备许可证、贡献规范、安全策略、CI、单元测试、端到端测试和原子部署脚本，但“在真实目标服务器部署成功”仍需在你的 SSH、反向代理、证书、数据库和 Redis 环境中实测，不能由本地验证替代。

## 功能与安全边界

- 注册时创建租户，第一个账号成为租户管理员。
- 用户、设置、公告、投递与通知均按 `tenantId` 隔离。
- Redis 存储 session；角色、状态或密码变化后，通过 `authVersion` 撤销旧 session。
- 登录和注册使用 Redis Lua 脚本做 IP、租户与账号维度限流；Redis 不可用时认证入口拒绝请求。
- 公告通过 BullMQ 异步投递，通知写入使用唯一索引和 upsert 保证幂等。
- `/api/health/live` 是进程存活探针；`/api/health` 检查 MongoDB、session Redis、两条 BullMQ 队列和静态首页。
- Bull Board 默认关闭。启用后使用独立 HTTP Basic 运维账号，只读展示全局队列；租户管理员无权访问。
- 飞书通知目前**未实现**，配置接口会拒绝启用，不会伪装成已生效。

## 运行要求

- Node.js 24（见 `.node-version` 和 `.nvmrc`）
- pnpm 11.10.0（由 `packageManager` 固定）
- Docker 与 Docker Compose（本地 MongoDB/Redis 和 E2E 使用）

依赖供应链设置了 24 小时最小发布时间；TypeScript 7 和 Vite 8 的已锁定平台包在 `pnpm-workspace.yaml` 中显式排除。

## 本地开发

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm mongo:keyfile
cp .env.example .env
docker compose up -d --wait
pnpm dev
```

- Web 开发地址：`http://localhost:5173`
- API 地址：`http://localhost:3000`
- Bull Board：默认关闭；如需本地查看，配置独立的 `BULL_BOARD_USERNAME`、`BULL_BOARD_PASSWORD` 并设置 `BULL_BOARD_ENABLED=true`

Docker Compose 仅把 MongoDB 和 Redis 绑定到 `127.0.0.1`。`.env.example` 中的密码和 session secret 只用于本地开发，不能用于生产环境。

API 开发命令不会使用缺少 decorator metadata 的 `tsx watch`。它先做一次完整 TypeScript 编译，再并行运行 `tsc --watch` 和 `node --watch dist/main.js`。因此删除 `dist` 后也会重新发射可运行文件。

## 构建与启动

```bash
pnpm build
pnpm start
```

构建顺序：

1. 清理并编译 NestJS API；
2. 构建 React Web；
3. 将 `apps/web/dist` 复制到 `apps/api/public`。

生产启动入口为 `apps/api/dist/main.js`。不要把旧 `dist` 当成发布产物；`pnpm release` 会重新执行构建并校验入口和静态首页。

## 校验与测试

```bash
pnpm check          # API/Web typecheck + build
pnpm test           # API 单元测试
pnpm test:e2e       # 独立端口、独立 MongoDB DB、Redis DB 14/15 的真实链路测试
pnpm test:deploy    # 生成真实 release，用 fake PM2/pnpm/curl 模拟首次部署、更新与回滚
pnpm notices:check  # 第三方许可证清单是否与生产依赖一致
pnpm audit --prod
pnpm verify         # check + 单测 + E2E + notices + 部署模拟
```

E2E 会验证 readiness、静态首页、Bull Board 独立认证、注册/session、用户 CRUD 权限、非法分页和 Mongo ID、资料维护开关、密码重置后的 session 撤销、公告幂等投递、退出登录与 SIGTERM 优雅关闭。测试结束会删除专用 MongoDB 数据库并清空专用 Redis DB，不使用默认业务数据库。

CI 定义在 `.github/workflows/ci.yml`，会启动 Docker 依赖并执行静态检查、单元测试、E2E、第三方 notices 校验、release 部署/回滚模拟和生产依赖审计。

## 数据库索引准备

生产环境设置了 `autoIndex=false`，部署前必须显式执行：

```bash
pnpm build
pnpm db:indexes
```

该命令会：

- 把历史用户缺失的 `authVersion` 初始化为 `0`；
- 对 Tenant、User、TenantSetting、Announcement、AnnouncementDelivery、Notification 执行 `createIndexes()`；
- 不删除数据库里额外存在的索引。

### 上线前必须检查的历史重复通知

公告通知唯一索引是：

```text
{ tenantId, userId, type, sourceId }
partialFilterExpression: { type: "announcement" }
```

如果旧数据库已经存在重复公告通知，`pnpm db:indexes` 会明确失败。项目当前**没有自动删除或合并历史数据的迁移**，因为静默去重可能造成数据损失。上线前应先备份数据库，查询重复组，按业务规则人工确认保留记录，再重新执行索引命令。

## 生产环境配置

从 `.env.example` 创建远端部署根目录的 `.env`，至少完成以下修改：

- `NODE_ENV=production`
- `SESSION_SECRET` 使用至少 32 字符的随机值；公开占位值会导致启动失败
- `COOKIE_SECURE=true`，并确保外部访问使用 HTTPS
- 经过反向代理时正确设置 `TRUST_PROXY`；值可以是 `true`、`false`、代理层数或 Express trust proxy 字符串
- MongoDB、session Redis、BullMQ Redis 使用受限网络与独立凭据
- 不使用 `.env.example` 中的 `change-me`
- 如启用 Bull Board，使用独立运维账号和至少 16 字符的随机密码
- `COOKIE_SAME_SITE=none` 时必须同时设置 `COOKIE_SECURE=true`

生产配置校验会拒绝公开占位 secret、不安全 Cookie、公开 MongoDB 密码和不完整的 Bull Board 凭据。

## Release 产物

```bash
pnpm release
```

产物写入 `.release/mb-admin/`，包含：

- 不可变 release 目录；
- `tar.gz` 发布包；
- SHA-256 校验文件；
- 构建元数据与逐文件 manifest；
- API 编译结果、Web 静态资源、生产 lockfile、PM2 配置、README、MIT LICENSE、CHANGELOG 与 `THIRD_PARTY_NOTICES.txt`。

发布包不包含 `.env` 和开发依赖。release 内的 package scripts 只保留实际可用的 `start` 与 `db:indexes`，不会暴露缺少源码时必然失败的开发、测试或二次发布命令。`THIRD_PARTY_NOTICES.txt` 由以下命令生成：

```bash
pnpm notices:generate
```

对安装包未附带 LICENSE/COPYING/NOTICE 原文的依赖，清单会明确标记为“仅有 package metadata 声明”，不会假装许可证文本完整。

## SSH 原子部署

远端前置条件：

- Linux + Bash；
- 与 `.node-version` 同主版本的 Node.js；
- 与 `packageManager` 完全一致的 pnpm；
- PM2、rsync、tar、sha256sum、curl；
- 可以访问 MongoDB、Redis 和 npm registry；
- 部署根目录已经存在，且包含生产 `.env`；该文件必须执行 `chmod 600`（或使用更严格权限）；
- SSH BatchMode 可用。

先做本地产物演练，不连接服务器。dry-run 只要求本机具备 Git、pnpm 和 tar，不要求安装 SSH、rsync，也不会读取远端部署 helper：

```bash
pnpm run publish -- --dry-run user@example.com /home/mb-admin
```

执行真实部署：

```bash
pnpm run publish -- user@example.com /home/mb-admin
```

可选参数：

```text
--health-url <url>
--retain <count>
--health-attempts <n>
--health-interval <seconds>
```

部署链路：

1. 检查本地工具、Git commit 与干净工作区；
2. 全量构建并生成 release、逐文件 manifest、tar.gz 和 SHA-256；
3. 通过 SSH 检查远端 Node/pnpm/PM2/rsync/tar/curl、部署目录、`.env` 权限和运行时版本；
4. 上传 archive 与 checksum，同时把发布端已计算的 SHA-256 作为 SSH 参数传给远端；远端先比对这个信任锚，再自行计算 archive SHA-256，不能只信任同批上传的 checksum 文件；
5. 解包前拒绝越界路径，解包后拒绝符号链接、未登记文件、大小或 SHA-256 不一致的 payload；
6. 在不挂载生产 `.env` 的情况下安装冻结的生产依赖，避免依赖 lifecycle script 读取生产 secret；安装完成后才链接 `.env` 并执行 `pnpm db:indexes`；
7. 原子切换 `current` symlink，使用 `pm2 startOrReload` 激活；
8. `/api/health` 通过后，每次部署都执行 `pm2 save`，确保机器重启不会 resurrect 旧 release；
9. 激活、健康检查或 `pm2 save` 失败时，把 `current` 和 PM2 运行态切回旧 release，并重新保存旧版本的 reboot state；
10. release 清理是健康版本提交后的维护动作；清理失败会输出明确 WARNING，但不会回滚已经健康且已保存的版本。

PM2 配置会解析 `current` 后面的真实 release 目录，使运行中的进程固定到不可变版本。默认保留 5 个 release，至少保留 2 个。`pnpm test:deploy` 已把首次部署、更新部署、索引失败隔离、健康失败回滚、发布端 hash 信任锚、`.env` 权限和 `pm2 save` 失败回滚纳入 CI 回归。

> 以上验证属于本地隔离运行和远端脚本模拟，不等于真实生产部署。没有目标 SSH 主机时，仍无法证明 HTTPS/反向代理、真实用户与文件权限、网络 ACL、生产 MongoDB/Redis、PM2/systemd 开机恢复和证书续期已经正确，必须在目标环境完成一次发布与回滚演练。

## 开源治理

- 许可证：[MIT](LICENSE)
- 贡献指南：[CONTRIBUTING.md](CONTRIBUTING.md)
- 行为准则：[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- 安全策略：[SECURITY.md](SECURITY.md)
- 变更记录：[CHANGELOG.md](CHANGELOG.md)
- 第三方声明：[THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)
- Issue/PR 模板、Dependabot 和 GitHub Actions 位于 `.github/`

## 当前明确缺口

以下事项不能用“脚手架基本可用”掩盖：

1. 公告尚未保存不可变的收件人快照；已发布公告只能依据投递记录和发布时间尽力修复，不能在用户状态变化后 100% 重建历史收件人集合。
2. 历史重复公告通知没有自动去重迁移，首次创建唯一索引前需要人工审计数据。
3. 飞书通知尚未实现。
4. 尚未在你的真实 SSH/HTTPS/反向代理/生产 MongoDB/Redis 环境完成部署和回滚演练。
5. 当前未生成 SBOM、SLSA provenance、签名 tag 或签名 release artifact；对要求可验证供应链的组织仍不够。
6. GitHub Actions 目前使用主版本 tag，而不是固定到完整 commit SHA；尚未达到 OpenSSF Scorecard 对工作流依赖固定的高要求。
7. 当前没有 ESLint 规则、覆盖率阈值和浏览器级 E2E，质量门禁仍属于基础级，不是成熟框架级。
8. 仓库公开可见性、Private Vulnerability Reporting、分支保护、必需审查和维护者 MFA 属于 GitHub 托管设置，无法由代码文件自动保证；正式公开前必须逐项启用并用匿名账号验证链接。

## License

MIT © MB Admin contributors。第三方依赖许可证见 `THIRD_PARTY_NOTICES.txt`。
