# T-009 对话知识问答、模式展示与版本来源全文 实现记录

- 测试文档：`T-009.md`（用户已确认）。
- 本记录由 Tester 在首次独立验收前依据实际代码补齐；开发自验不作本轮通过证据。

## 第 2 次：FAIL1 定点复验（2026-12-06，基线 1c7b5d9 + 首次验收冻结集成）

仅 `V2Answer.tsx`、`V2SourcesPanel.tsx` 修改。配置、工厂、阶段、检索/存储算法与其余功能不变，无提示词或模型。

| 修复规则 | 对应约束 | 代码核对 |
|---|---|---|
| 来源入口只对knowledge或legacy非空显示 | AC068、T009§5 | 一致，复验旧空来源 |
| legacy完整KnowledgeHit展示保存的引用/分数，明确缺少历史配置 | AC067、TC4、T009§5 | 一致，不补造当前配置 |
| 按精确versionId读取，缺偏移时只从该版本的匹配chunk取得；核对docId、块ID、正文与范围 | AC066/067/068 | 一致，复验有效/缺失/不一致版本 |
| 返列表继续按versionId+chunkId定位新按钮还焦，关闭回入口 | TC2 | 规则沿用，复验影响路径 |

本次复现测试及原业务断言未修改；无待用户定。实际结果见报告顶部追加的retry1记录，首次FAIL保留。

复验结果：**PASS**。原两例2/2通过；旧有效原文、旧空入口、现代快照、缺版本/正文不符/偏移不符、缺内容类型提示均独立通过，三尺寸返列表/关闭还焦通过。原服务16+旧31+复现2去重49条通过（T007初次端口冲突，关闭自有服务后15/15补跑通过）。type-check/lint/build退出0。首次FAIL证据保留，没有待用户定。

## 第 1 次：首次独立验收（2026-12-06，基线 1c7b5d9）

### 配置

| 项 | 实际值 | 文件 |
|---|---|---|
| 运行与数据 | V2 simulation；默认 IndexedDB `ai-assistant-v2`，测试随机库 | services/v2.ts、pages/V2Page.tsx、mocks/v2/repository.ts |
| 阶段 | scope→retrieve→compose；正式页面每阶段180ms，检索后单次250ms；100ms读任务状态 | mocks/v2/index.ts、pages/V2Page.tsx |
| 检索默认 | hybrid，topK5，threshold0.3，vectorWeight0.5，rerank=false | mocks/v2/knowledge.ts |
| 分块与上传 | 沿T008：通用500/50、层级/父子/表格；知识20件×20MiB，任务5件×20MiB | mocks/v2/knowledge.ts、index.ts |
| 失败/恢复 | knowledgeSearch→RETRIEVAL_FAILED；versionRead→SOURCE_UNAVAILABLE；显式retryRun；无外部自动重试 | mocks/v2/index.ts、knowledge.ts、types/v2.ts |
| 界面 | 桌面来源420px、≤1200px为360px、≤760px原生Dialog；正文按既有14px体系 | pages/v2-sources.css、V2SourcesPanel.tsx |

### Agent 工具与提示词

没有真实Agent、模型提示词、密钥或外部工具调用。场景与文档为本地fixture；公开处理摘要不表示模型内部推理。

### 功能与程序规则核对

| 实际代码规则 | 测试约束 | 初始代码核对 |
|---|---|---|
| 按当前问题固定关键词提取查询；范围/启用过滤先于每库topK，跨库合并 | 03、09—11 | 一致，待实际运行 |
| answerSources按answerId保存，包含库配置版本、名称、命中偏移/范围/contentKind，与最终回答同事务 | 03、05、16 | 一致，待实际运行 |
| hit/empty/failed/none不同状态；检索失败保留可读Answer及失败快照 | 06、07、15 | 一致，待实际运行 |
| 提交前复核文档门禁、activeVersion和范围，失效不存回答 | 14 | 一致，待实际运行 |
| 完整版本UTF-16定位，块/版本不一致显示不可用；返列表以分块ID找新按钮还焦 | 04、08、UI-02/04 | 一致，待浏览器验证 |
| 上传版本upload_preview，原Blob独立保存；内置builtin，旧类型legacy_unknown | 04、05、12、13 | 一致，待运行/视觉验证 |
| 阶段真实更新、快速折叠/深度展开；深度公开分析/依据/建议段落 | 01、02、UI-01 | 一致，待运行/视觉验证 |
| 失败/非检索不把未执行步骤标完成 | 07、15、16 | 一致，待运行 |
| 页面支持services注入，生产默认工厂惰性；测试宿主仅一次性注入faults | UI-04 | 一致，待独立宿主验证 |
| 旧回答统一legacy/unknown；V2Answer当前对所有kind≠none显示入口，未额外判断legacy空sources | tech-spec T009§5：legacy空不显示按钮 | 存在疑点，定向复现后判定；不改测试标准 |

无“待用户定”的产品取舍。所有运行结果、视觉与回归结论以 `.sdd/test-reports/test-T-009.md` 为准；本表初始代码核对不代表通过。

### 首次验收结果补充

原47项（T00916+T007/T00831）和新记录UI链路通过；新增旧历史复现2失败。上表legacy疑点已证实，处理为**改代码**：V2Answer.tsx18须排除legacy空来源入口；V2SourcesPanel.tsx57/59须让有效旧版本可打开。新记录程序约束与实测一致，其余无待用户定。详细结果见test-T-009报告。
