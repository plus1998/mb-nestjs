# Changelog

本文件记录 MB Admin 的重要变更。

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### Added

- 添加 MIT License、贡献指南、行为准则、安全策略、Issue/PR 模板、Dependabot 和 GitHub Actions CI。
- 添加第三方依赖许可证清单生成与 lockfile 一致性校验；对安装包缺失许可证原文的依赖显式标记。
- 添加 `/api/health/live` 存活探针和包含 MongoDB、Redis、BullMQ、静态首页检查的 `/api/health` readiness。
- 添加显式 MongoDB 索引准备脚本，生产部署在激活新版本前执行 `pnpm db:indexes`。
- 添加 Redis Lua 登录/注册限流、Bull Board 独立 Basic Auth 只读运维入口以及默认关闭策略。
- 添加 release 构建元数据、逐文件 SHA-256 manifest、不可变产物目录和部署/回滚模拟回归测试。
- 统一 Node.js、pnpm 版本与基础编辑器配置。

### Changed

- API 开发链路改为完整 TypeScript 首次编译，再并行运行 `tsc --watch` 和 `node --watch`，避免 decorator metadata 缺失和陈旧构建产物。
- API 构建会清理旧输出并重新生成 `dist/main.js`；Web 构建后由 NestJS 同端口托管静态资源。
- Bull Board 与租户管理员权限解耦，使用独立运维账号且禁止写操作。
- 公告投递改为幂等 upsert、失败重试和缺失通知补投；Dashboard 和通知查询补齐租户隔离。
- 发布脚本在依赖安装阶段不暴露生产 `.env`，安装完成后才执行数据库索引准备。
- 每次健康激活后都执行 `pm2 save`；release 清理改为提交后的维护动作，清理失败只报警，不回滚健康版本。

### Fixed

- 修复 release 从仓库根目录启动时相对 `STATIC_ROOT` 被解析到错误目录，导致 readiness 返回 503 的问题。
- 修复角色、账号状态或密码变化后旧 session 仍可继续使用的问题，并阻止管理员自我降级或禁用。
- 修复非法 MongoDB ID、分页边界、DTO 转换、正则注入和 bcrypt UTF-8 72 字节边界处理。
- 修复设置接口前端错误处理、全局 401 状态和未实现飞书配置被误认为生效的问题。
- 修复后续 release 未保存 PM2 reboot state，机器重启后可能恢复旧版本的问题。
- 修复 symlink 切换、健康检查和 `pm2 save` 失败时旧版本链接、运行态与开机状态恢复不完整的问题。
- 修复通过 `pnpm run publish -- ...` 调用时参数分隔符被误判为未知选项的问题。
- 修复运行时 release 暴露缺少源码后必然失败的开发、测试和二次发布脚本的问题。

### Security

- 生产配置会拒绝公开占位 secret、不安全 Cookie、公开 MongoDB 密码和不完整的 Bull Board 凭据。
- 发布端通过 SSH 传递本地已知 SHA-256；远端同时校验 publisher hash、checksum、archive 和解包后的完整 payload manifest。
- 发布包拒绝控制字符、路径穿越、反斜杠和符号链接；远端解包禁用归档 owner/permission 继承。
- 远端生产 `.env` 必须为 `600` 或更严格，且依赖 lifecycle script 无法在安装阶段读取生产 secret。
- 防止在不存在受管 `current` symlink 时接管同名非托管 PM2 进程。

## [0.1.0] - 2026-07-09

### Added

- 初始化 pnpm workspace，包含 NestJS API 和 React 管理端。
- 添加基于 Redis session cookie 的注册、登录和退出流程。
- 添加租户隔离、用户管理、租户设置、公告投递和通知功能。
- 添加 MongoDB 单节点副本集、Redis、BullMQ 和 Bull Board 的本地开发配置。
- 添加前后端构建、静态资源整合与 PM2 发布流程。
