# 贡献指南

感谢你考虑为 MB Admin 做出贡献。提交代码、文档、问题报告或设计建议前，请阅读本指南和 [行为准则](CODE_OF_CONDUCT.md)。参与本项目即表示你同意遵守行为准则。

## 在开始之前

- **安全漏洞**：不要创建公开 Issue。请按照 [安全策略](SECURITY.md) 使用 GitHub Private Vulnerability Reporting。
- **缺陷报告**：使用 Bug Report Issue 表单，提供最小复现、环境信息和经过脱敏的日志。
- **功能建议**：使用 Feature Request Issue 表单，说明使用场景、目标用户、替代方案及多租户影响。
- **较大的改动**：先创建 Issue 讨论范围和设计，避免实现方向与项目目标不一致。

## 开发环境

项目使用 pnpm workspace，推荐使用仓库声明的运行时版本：

- Node.js 24
- pnpm 11.10.0
- Docker 与 Docker Compose

初始化本地环境：

```bash
pnpm install --frozen-lockfile
pnpm mongo:keyfile
cp .env.example .env
docker compose up -d --wait
pnpm dev
```

停止并清理本地依赖服务：

```bash
docker compose down -v
```

不要提交 `.env`、MongoDB keyfile、访问令牌、真实用户数据或其他密钥。示例配置只能包含安全的占位值。

## 分支与提交

从最新的 `main` 创建短生命周期分支。建议使用以下命名：

- `feat/<topic>`：新功能
- `fix/<topic>`：缺陷修复
- `docs/<topic>`：文档改动
- `chore/<topic>`：维护性改动

提交信息建议遵循 Conventional Commits，例如：

```text
feat(auth): add session expiration handling
fix(tenants): enforce tenant scope in query
```

每个提交应保持聚焦、可审查，并避免混入无关格式化或重构。

## 开发约束

变更应保持项目已有架构和安全边界：

- 业务数据必须按 `tenantId` 隔离；查询、写入、队列任务和缓存都不能跨租户泄漏数据。
- 身份认证基于服务端 session 和 cookie，不要在未讨论的情况下改为 JWT 或把敏感状态放入浏览器。
- 输入必须经过校验，日志和错误响应不得包含密码、session、令牌、连接串或个人敏感信息。
- 数据库、队列或配置结构的兼容性变化必须在 Pull Request 中说明升级与回滚方式。
- 新行为应补充对应测试；缺陷修复应尽可能先添加能够复现问题的测试。
- 不要为了让检查通过而跳过、弱化或静默忽略失败。

## 提交前检查

在提交 Pull Request 前运行完整项目门禁：

```bash
pnpm verify
pnpm audit --prod
```

`pnpm verify` 包含 API/Web 类型与构建检查、单元测试、真实 MongoDB/Redis E2E、第三方许可证清单校验，以及使用 fake PM2/pnpm/curl 的 release 部署与回滚模拟。

端到端测试依赖 MongoDB 和 Redis。请先执行：

```bash
pnpm mongo:keyfile
docker compose up -d --wait
```

如果某项检查无法运行，请在 Pull Request 中明确写出未运行的命令、直接原因和仍待验证的风险；不要仅写“未测试”或用替代成功结果掩盖缺口。

## Pull Request 要求

Pull Request 应当：

1. 说明问题、解决方案和刻意未处理的范围。
2. 关联对应 Issue；若没有 Issue，解释为何改动足够小且无需预先讨论。
3. 列出实际执行的验证命令及结果。
4. 说明安全、多租户、数据迁移、配置和向后兼容性影响。
5. 对界面改动提供截图或录屏，对 API 改动提供请求与响应示例。
6. 根据用户可见变化更新文档和 `CHANGELOG.md` 的 `Unreleased` 部分。
7. 在本地执行并记录质量门禁结果，同时处理审查意见；不要自行合并尚有未解决审查意见的变更。

维护者可能要求拆分过大的 Pull Request，或在设计、安全性、测试覆盖不足时暂缓合并。

## 许可证

提交贡献即表示你有权提交该内容，并同意你的贡献按本仓库的 [MIT License](LICENSE) 发布。
