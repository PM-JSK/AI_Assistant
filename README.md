<div align="center">

# AI Assistant · 员工 AI 助手

**让企业知识可检索、回答有依据、任务可追溯。**

面向员工的 AI 助手与 Agent 综合平台

![Version](https://img.shields.io/badge/version-0.1.0-blue)
![Stage](https://img.shields.io/badge/stage-MVP-orange)
![React](https://img.shields.io/badge/frontend-React%20%2B%20TypeScript-61dafb)
![FastAPI](https://img.shields.io/badge/backend-FastAPI-009688)

[功能介绍](#功能介绍) · [快速开始](#快速开始) · [版本规划](docs/version-history.md) · [技术方案](docs/tech-spec.md)

</div>

---

## 项目简介

AI Assistant 围绕企业资料提供有来源的知识问答与知识管理，逐步扩展技能、专家和定时任务能力。

当前 **v0.1.0 MVP** 已完成逐任务验收，适合本地学习、演示和继续开发。技能、专家、定时任务目前为预留页面。将代码推送到 GitHub 不会自动启动在线应用；当前尚未作为生产系统部署。

## 功能介绍

| 模块 | 当前能力 | 状态 |
| --- | --- | --- |
| 登录 | 本地演示账号与会话 | 已实现 |
| 任务与历史 | 新任务、多轮对话、历史列表、刷新恢复；首条有效消息才建档 | 已实现 |
| 真实知识问答 | IT 与非 IT 资料均支持，接入真实模型检索与生成 | 已实现 |
| 来源追溯 | 查看实际文档、版本、章节和原文 | 已实现 |
| 冲突与不足 | 明确资料不足；冲突提供两处具体原文定位 | 已实现 |
| 知识维护 | Markdown 上传、同名替换、启用、停用、作业状态查询 | 已实现 |
| 资料阅读 | 卡片列表、全宽搜索、筛选、章节目录、Markdown 正文 | 已实现 |
| 可靠性 | 幂等、超时和失败恢复、多问题结果检查点 | 已实现 |
| 调用控制 | 预算账本、上限保护、流程 Trace | 已实现 |
| 技能 / 专家 / 定时任务 | 导航与空白页 | 预留 |

替换成功才启用新版本，失败保留旧版；停用资料不再参与后续回答，历史来源快照仍保留。当前不执行外部工具、不转人工，也不把资料外的推测当作知识答案。

## 技术架构

```mermaid
flowchart LR
    U[员工] --> F[React / TypeScript]
    F --> A[FastAPI]
    A --> K[知识管理与持久作业]
    A --> G[LangGraph 问答流程]
    K --> D[(SQLite)]
    G --> D
    G --> M[百炼：对话 / 向量 / 重排]
    K --> M
```

| 层次 | 技术 |
| --- | --- |
| 前端 | React 19、TypeScript、Vite 6 |
| 后端 | Python、FastAPI、Pydantic、SQLAlchemy |
| AI 编排 | LangGraph；理解、检索、判定、生成、来源有效性检查 |
| 检索 | 向量与关键词召回、融合排序、模型重排 |
| 模型 | 百炼北京地域；qwen-plus / text-embedding-v3 / qwen3-rerank |
| 数据 | SQLite；文档版本、章节、切片、QA、任务、消息、来源快照 |
| 验证 | pytest、Vitest、Playwright |

**问答流程：理解问题 → 检索 → 重排与证据判断 → 有据回答或不足/冲突提示 → 来源有效性检查 → 持久保存。**

## 快速开始

以下为 macOS / Linux 的本地部署步骤。推荐 Python **3.12**（已验证 3.12.16）、Node.js **24**，并准备 Git、npm 和 uv。项目声明 Python ≥3.11，但不代表所有版本均已验收。

### 1. 克隆与安装

```bash
git clone https://github.com/PM-JSK/AI_Assistant.git ai-assistant
cd ai-assistant
uv sync --python 3.12 --locked
cd frontend
npm ci
cd ..
```

尚未安装 uv 时，可先执行 `python3 -m pip install uv`。

### 2. 配置真实模型

```bash
cp backend/.env.example backend/.env
```

编辑 `backend/.env`，按下方配置表填写自己的模型端点、API Key 和预算。私有文件不提交 Git。当前配置实现从此文件读取，**不要仅依赖终端 export 环境变量**。

三类模型服务都需要访问权限；只填写 Key 而缺少端点无法运行真实问答。工作空间 ID 不会自动补齐端点。

### 3. 启动后端

在项目根目录执行：

```bash
.venv/bin/python backend/scripts/serve_preview.py --budget-limit 1.00
```

`1.00` 为新安装示例的累计人民币上限。脚本启用真实模型，上传与问答可能计费。上限包含历史消耗和未结算预留，不是新增额度，不要删除账本以绕过限制。

维护者本机当前使用 `--budget-limit 2.50`，本轮总授权为 3 元；新用户按自己的预算配置。

### 4. 启动前端

另开终端，在项目 `frontend` 目录执行：

```bash
npm run dev -- --host 127.0.0.1
```

| 入口 | 地址 / 凭据 |
| --- | --- |
| 应用 | http://127.0.0.1:5199/ |
| 健康检查 | http://127.0.0.1:8099/api/health |
| 演示账号 | `admin` |
| 演示密码 | `admin` |

预览脚本固定演示凭据，只监听本机地址。端口被占用时先停止对应旧实例。健康接口成功表示服务存活，不代表模型端点或余额已验证。

### 5. 上传与问答

1. 登录后进入“知识库”。
2. 上传 UTF-8、非空的 `.md` 文件，大小不超过 **5 MiB**；可先使用 [演示资料](backend/demo/preview-demo.md)。
3. 等待处理成功并确认资料启用。
4. 点击“新任务”，提出资料能够回答的问题。
5. 展开来源，核对章节和原文。

**新克隆不包含实际用户知识资料、数据库或历史对话。** 维护者本机已有的 10 份资料、166 节及一份演示资料是本机数据，不随 Git 分发。

## 配置说明

模板：[backend/.env.example](backend/.env.example)。不要在配置值后附加说明文字。

| 配置项 | 填写说明 |
| --- | --- |
| `MODEL_REGION` | 当前实现要求 `cn-beijing` |
| `REPLY_MODE` | `real`；预览脚本也会显式指定真实模式 |
| `DASHSCOPE_API_KEY` | 自己的百炼 API Key，仅本机保存 |
| `CHAT_API_URL` | 完整对话端点，兼容当前 Chat Completions 请求及响应 |
| `EMBEDDING_API_URL` | 完整向量端点，支持当前适配器中的 compatible-mode 或原生格式 |
| `RERANK_API_URL` | 完整重排端点，使用当前适配器支持的原生格式 |
| `CHAT_MODEL` | `qwen-plus` |
| `EMBEDDING_MODEL` | `text-embedding-v3` |
| `RERANK_MODEL` | `qwen3-rerank` |
| `REAL_CALL_BUDGET` | 非负人民币数值；预览共享账本上限以 `--budget-limit` 为准 |
| `REAL_CALL_BUDGET_CURRENCY` | 模板保留项，填 `CNY`；当前账本固定人民币 |
| `BAILIAN_WORKSPACE_ID` | 工作空间信息；当前不会据此自动生成端点 |

适配器限制已核验的模型名称，不能只修改模型名就任意切换供应商。默认单调用超时 30 秒、回答作业 120 秒、入库 600 秒。完整字段见 [后端配置](backend/src/core/config.py)。本地费用估算不等于供应商实际账单。

开发前端默认将 `/api` 转发到 `http://127.0.0.1:8099`；可在 `frontend/.env.local` 配置 `VITE_BACKEND_PROXY_TARGET` 修改代理地址。

## 数据与部署范围

| 路径 | 用途 |
| --- | --- |
| `backend/data/real-preview.db` | 预览业务数据 |
| `backend/data/test-it-helpdesk/dev-real-t001.budget.db` | 共享预算账本，保留历史目录名 |
| `backend/.env` | 私有模型配置 |

上述文件不纳入 Git。备份时先停止服务，再保留整个 `backend/data/` 目录及安全存放的私有配置；恢复时同时考虑业务数据与费用历史。代码回退不等于数据自动回退。

`backend/scripts/import_knowledge_docs.py` 是本机历史导入脚本，包含特定目录和 10 份文件校验，不是通用部署入口；新环境推荐从网页上传。

目前提供本地运行方法，尚无 Docker、自动化云部署、生产代理及正式多用户权限方案。`npm run build` 生成 `frontend/dist`，但开发代理不会进入构建产物。未来服务器部署需另行配置 `/api` 反向代理、HTTPS、生产认证、持久化、备份和进程管理，不能把固定 `admin/admin` 的演示服务直接暴露到公网。

## 开发与验证

后端测试，在项目根目录执行：

```bash
.venv/bin/python -m pytest backend/tests --timeout=120 -q
```

前端检查，在 `frontend` 目录执行：

```bash
npm run lint
npm run build
```

浏览器测试需要按说明准备**隔离服务与数据**，不要针对用户资料库执行变更测试。使用已安装的 Chrome 示例：

```bash
T005_BROWSER_CHANNEL=chrome npm test -- --run tests/t005
```

详见 [浏览器测试准备](frontend/tests/t005/README.md)、[T-005 测试设计](docs/tests/T-005.md)、[T-006 测试设计](docs/tests/T-006.md)。构建成功不代表真实模型、业务和视觉验收全部通过。

## 项目结构

```text
ai-assistant/
├── backend/
│   ├── src/               # API、领域、存储、AI 流程与作业
│   ├── scripts/           # 预览和维护脚本
│   ├── tests/             # 后端测试
│   ├── demo/              # 演示资料
│   └── data/              # 本地数据，不入库
├── frontend/
│   ├── src/               # 页面、组件和接口客户端
│   └── tests/             # 浏览器和交互测试
├── docs/
│   ├── version-history.md # 版本计划与更新记录
│   ├── PRD.md             # 产品需求
│   ├── tech-spec.md       # 技术方案
│   ├── ui-style.md        # 界面规范
│   ├── prototypes/        # 原型
│   ├── tests/             # 测试设计及实现记录
│   └── acceptance/        # 验收说明
├── .sdd/                  # 项目和任务记录
├── pyproject.toml
└── uv.lock
```

## 版本规划与文档

**统一入口：[版本计划与更新记录](docs/version-history.md)**。

每次范围调整、任务验收和版本交付同步维护，覆盖前端、后端、界面、数据、AI 流程、修复、验收及遗留事项。

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| v0.1.0 MVP | 真实知识问答、知识维护、来源定位、任务历史、预留页面 | 已验收，本地交付 |
| v0.2.0 候选 | 界面体验、错误提示、性能、技能/专家/定时任务能力 | 具体范围待确认，未排期 |
| 后续生产化 | 多用户权限、部署备份、稳定性、AI 评测与费用治理 | 长期方向，未排期 |

其他文档：[产品需求](docs/PRD.md) · [技术方案](docs/tech-spec.md) · [界面规范](docs/ui-style.md) · [设计决策](docs/decisions.md) · [任务记录](.sdd/tasks.json)。

已知限制：真人系统中文输入法尚未验证；主打包块有大于 500KB 提示；部分入库错误原因仍保留原码；可选相似问法保守省略，自动提炼 QA 仍需核对原文。详细处置见版本记录。
