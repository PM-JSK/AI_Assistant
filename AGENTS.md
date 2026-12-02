# Managed Project Entry

This project is managed by SDD Harness SDD_V2.

Recommended workflow: open the Harness root, not this project folder:

```text
../../
```

Core rules live in:

```text
../../harness-core/
```

Project files live here:

```text
.sdd/
docs/
frontend/
backend/
```

Do not create local `.cursor/`, `.claude/`, `.codex/`, or `.codebuddy/` rule copies inside this project unless the Harness explicitly asks for it.

## 版本计划与更新记录

用户要求持续维护 [docs/version-history.md](docs/version-history.md)，作为本项目每个版本的统一计划与交付记录。

- 版本立项、需求/设计调整、逐任务验收、版本交付和遗留项转移时，同步更新此文档；不得只在聊天里汇报。
- 每版覆盖前端、后端、界面交互、数据、AI 流程、集成、测试、发布运维；无变化也明确注明。
- 区分候选计划、已确认范围和实际交付；记录任务及证据、失败与修复、未验事项、数据迁移/回滚和已知限制。
- 保留历史及延期原因，后续更正追加日期和依据。不得将计划写成已实现，不记录密钥或完整用户资料。
- 沿用逐任务验收约定；本文件不替代 `.sdd/tasks.json`、PRD 或技术方案。新版本开始前先阅读本文件，交付前检查是否已同步。
