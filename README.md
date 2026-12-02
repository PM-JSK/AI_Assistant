# 员工 AI 助手 MVP

本地学习和演示版本。真实知识库问答、资料上传/替换/启停、来源与冲突定位、任务历史已完成逐任务验收。技能、专家、定时任务为预留空白页。界面后续迭代；真人系统中文输入法未验证，已按用户接受范围留下一版。

## 版本计划与更新记录

统一入口：[版本计划与更新记录](docs/version-history.md)。包含当前 MVP 的各层功能、设计、修复与验收证据，以及下一版候选计划和遗留事项。每次版本范围调整、任务验收和交付均同步维护；候选计划不代表已确定的开发范围。

## 本机启动

已验证 Python 3.12.16（项目 `.venv`）及 Node 24。本机旧 Node/Python 存在依赖问题，使用下列路径。

项目根启动后端：

```sh
.venv/bin/python backend/scripts/serve_preview.py --budget-limit 2.50
```

另开终端进入项目的 frontend 目录：

```sh
export PATH=/opt/homebrew/opt/node@24/bin:$PATH
npm run dev -- --host 127.0.0.1
```

打开 http://127.0.0.1:5199 ，本地演示登录 admin / admin。后端监听127.0.0.1:8099。仅本地演示凭据，尚未作为线上生产系统部署。

已有依赖可直接运行；重新准备环境使用 `uv sync`，前端 `npm ci`。真实模型配置在 `backend/.env`，参考 `.env.example`，不提交密钥。既有数据在 `backend/data/real-preview.db`，包含knowledge_docs的10份资料166节及一份演示资料；运行数据不纳入Git存档，不要删除数据库。

## 预算

唯一账本为 `backend/data/test-it-helpdesk/dev-real-t001.budget.db`。所有调用共享用户授权的3元总额；当前预览累计保护上限2.50元，保留余量。启动参数是包含历史消耗和冻结预留的累计上限，不是新增额度；脚本默认1.00元。不要重置账本或自动扩大额度。最后验收时累计估算含预留0.937688元，实际后续使用会增加；估算不是供应商账单。

## 验证与限制

各任务证据与操作步骤见 `docs/acceptance/`；任务记录 `.sdd/tasks.json`。后端测试使用隔离SQLite；前端使用Vitest与Playwright本机Chrome。运行浏览器测试时按各测试README准备隔离服务，勿在用户库中执行突变用例。

```sh
.venv/bin/python -m pytest backend/tests --timeout=120 -q
```

前端构建与代码检查：`npm run build`、`npm run lint`。T006错误映射复验6项与T005失败恢复1项通过，完整真实浏览器矩阵通过；不能仅以构建代表验收。

已知限制：打包主块约504KB提示；个别CamelCase入库错误原因保留原码，但外层明确失败与旧版保留；可选相似问法保守省略，标准QA需以原文为依据。无线上发布、无远程仓库。
