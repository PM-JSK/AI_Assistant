# T-006 实现记录
首次派Tester，2026-12-01，变更基线0a917c9。范围：KnowledgePage、api/App/Sources/style、package/lock；已独立复核的annotate脱敏修复及真实导入保留。

## 实际实现
知识库先GET列表再并发GET各文档详情，卡片显示实际章节数、启停和失败状态；名称includes过滤，状态本地过滤。上传multipart，成功保存job_id到按account区分的localStorage，1.5秒轮询、错误5秒重试；刷新恢复原作业。详情替换强制同名，失败展示旧版保持。目录按实际sections滚动；Markdown采用react-markdown+remark-gfm；切片和QA可展开。来源按version_id+section_id显示不可变快照，冲突原文按钮定位对应来源。

## 配置和Agent
T006未改变Agent图、工具、提示词；沿用T003-impl完整记录及本轮已复核annotate补充：qa_pairs最多5组；结构修复仅返回schema白名单字段、数值长度，不含任意loc/input/msg，既有一次重试。实际默认qwen-plus/temperature0、embedding text-embedding-v3/1024、qwen3-rerank；单次30秒、问答120秒、入库600秒、format_retry1、上传5242880字节、消息2000字符，位置backend/src/core/config.py。正式隔离启动读取已配置.env但不输出认证字段。

## 程序约束对照
文件边界、同名版本事务、停用排除与历史快照、冲突位置校验、作业截止沿用既有后端，K组复验；无新增后端业务规则。客户端同名替换检查与API同名契约一致；任意命名新文件通过列表上传。主区卡片/搜索/目录按用户确认设计，OS IME下一版。未发现需用户决定的新行为；正式结果由测试报告记录，不能将此记录视为PASS。

## 第2次Tester派发：2026-12-01，retry1
新增services/errorMessage.ts统一错误说明；TaskPage读取作业/发送及KnowledgePage轮询、详情最近失败、请求错误复用。DEADLINE等已知机器码映射中文，未知全大写机器码兜底，可读消息保留。无模型、检索、预算和知识事务改动；本轮仅错误展示及刷新复验，前轮真实矩阵证据复用。
