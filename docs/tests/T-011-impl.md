# T-011 技能管理实现记录

## 第2次：retry1独立复验（2026-12-06，HEAD 9316f78＋冻结工作区）

唯一业务改动为 `services/skillEditor.ts:29`：QUOTE_SINGLE仅在新值不含CR/LF时保留单引号；多行值使用已有JSON转义双引号表示，仅替换原scalar源范围。配置、ZIP、存储、状态、UI和依赖未变。原单引号多行反例和相邻映射测试重验；原19＋新复现共20及旧66回归，三尺寸原失败编辑路径独立检查。测试文档/原断言不改，本轮证据 `t011/independent-20261206-retry1/`；首次FAIL保留在下方及报告历史中。

独立结论：PASS。原复现1/1、当前20及旧66去重86/86、三尺寸编辑/双向切换/保存刷新、CR/CRLF/引号相邻边界均通过；type/lint/build通过。合跑时旧T007/T009固定5199竞争，受影响17项未改断言串行复核通过，详细过程保留日志。程序映射约束现为“一致”，无待用户定项；未修改测试文档。

## 第1次：首次独立验收（2026-12-06，HEAD 9316f78＋本任务工作区）

由独立 Tester 按实际代码补记；开发自验不计作下列独立通过证据。测试文档 `T-011.md` 已获用户确认。独立报告为 `.sdd/test-reports/test-T-011.md`，本轮证据目录 `t011/independent-20261206-first/`。

### 配置与功能

| 配置/规则 | 实际值与位置 |
|---|---|
| 运行 | V2 simulation，正式 createV2Services；无HTTP模型、Agent执行或付费依赖 |
| ZIP库/解析器 | @zip.js/zip.js 2.25.1、yaml 2.9.1；package-lock固定；skillZip.ts与skillEditor.ts |
| 上传 | ZIP≤10×1048576字节；展开≤50×1048576；≤200文件含SKILL.md、不含目录；附属文件共用展开限制 |
| 路径/压缩 | 读取中央目录与本地头元数据；绝对/父段/反斜线/NUL/NFC冲突/重复/链接等拦截；仅store/deflate；CRC、重叠、展开实际累计检查 |
| 映射 | yaml源区间局部替换name/description；唯一围栏外ATX执行指引范围；无法映射锁定；保留未知字段、正文、资源 |
| 字段 | 显示名称/包标识独立；name NFKC 1—64码点、小写字母数字连字符规则；description≤1024；compatibility≤500；metadata字符串映射等 |
| 状态 | create草稿；save只写草稿；apply校验发布不可变版；启用优先有效版；停用保留；删除保留版本/历史 |
| 持久 | IndexedDB既有schema1增量四技能字段；首次list/create预置9项；requestId方法/内容/Blob哈希去重，修改expectedRevision；beforeCommit事务故障回滚 |
| UI | V2SkillsPage／独立v2-sk-* CSS；卡片3/2/1列；正式Dialog；新建与导入独立；文件/文件夹、预览、下载与状态操作 |

### Agent

无新增 Agent、工具执行或模型提示词。包内 allowed-tools、脚本、HTML 仅作为文本/原文件保存，UI说明启用不代表执行。

### 程序约束对照

| 测试文档约束 | 代码实现 | 初读处理 |
|---|---|---|
| 统一Result与DTO | skills.ts显式summary/detail/version映射、统一wrap | 一致，运行确认 |
| 导入只预览 | importSkillPreview只调用ZIP解析，不读写repository | 一致 |
| 无损映射 | 保留yaml source tokens/source range，局部编辑；复杂文本与注释独立检查 | 一致，待实际断言 |
| 草稿/有效版隔离 | skill聚合revision；skillVersions不可变；summary有效版优先 | 一致，运行确认 |
| ZIP原字节、空目录、预算 | 原始元数据预检＋zip.js流式累积；真实Blob；资源预算共用 | 一致，运行确认 |
| 无脚本副作用 | React pre转义；无包内eval/import；仅Blob下载 | 一致，UI/网络确认 |
| 幂等/并发/事务 | 请求签名含SHA-256、事务内revision；注入abort | 一致，运行确认 |
| 删除历史 | 仅delete s.skills；history/version不删 | 一致，运行确认 |
| 旧功能/存储 | 初始化缺失技能字段，不替换其他模块；导航增加技能页 | 一致，回归确认 |

未发现需改测试文档或待用户决定的新增范围；运行若发现不一致，在独立报告中精确列出，不能以本表初读替代验收。

### 首次验收结论补记

原19组业务测试、旧66回归、类型/lint/build、三尺寸正式UI及F006/F007关键手册路径通过。新增同契约复现证实单引号description遇到多行表单输入时生成非法YAML（skillEditor.ts:29），服务投影三字段null、UI描述清空并锁定；AC088、FLOW104-TC1 **改代码**。无待用户定项，无业务代码或原19断言修改。详细完整输入输出和证据见独立报告；总结果FAIL。
