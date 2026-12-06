# T-012 实现记录

## 第2次：retry1独立复验（2026-12-06，基线4798fe7）

仅记录首验后的修复：V2SchedulesPage在禁用前保存data-schedule-trigger标识，模态关闭且busy解除后定位触发按钮还焦；记录页读取可选metadata.persistenceErrors，以role=alert显示保存失败并提供刷新入口。runtime维护当前service owner内存Map，双重终态写入失败才填警告；listScheduleRuns按schedule过滤、跨页保留，持久记录终态或消失时清理，不伪造持久失败。DTO与tech-spec第627行后的兼容增量已同步。v2-schedules.css恢复三色渐变与6px状态圆角。

配置上限、模拟等待250ms、页面分页20和700ms轮询均未变；没有模型/提示词/新外部服务。程序约束处理：三项均为“改代码”，不修改原测试文档预期，暂无待用户定项。当前SHA与原测试完整性核对见 `.sdd/test-reports/t012/retry1-independent/basis-sha256.json`。复验结果：PASS。三份原复现通过，三尺寸27项直接影响路径通过；原15+旧86逐项有通过证据（全量初跑100/101，旧T010-08仅清库连接失败后定向复跑通过）。类型/lint/build通过。首验记录完整保留。


## 第1次：首次独立验收（2026-12-06，基线4798fe7）

本段由Tester读取冻结实现后补写；未执行模型。依据文件和9个业务文件SHA见 `.sdd/test-reports/t012/independent-first/basis-sha256.json`。开发前未保存SHA，不编造历史校验结果；当前测试与本Tester编写内容核对，无已知修改。

### 配置

| 项目 | 实际值 | 位置 |
|---|---|---|
| 模式 | 本地simulation，无模型、解析、OA或调度服务 | services/v2.ts、mocks/v2/index.ts |
| 时间 | Asia/Shanghai，固定UTC+8，输入年月日时分，比较精度毫秒 | services/schedulePlan.ts |
| 周期单位/边界 | minute/hour/day，正安全整数，ISO星期1—7，间隔溢出拒绝 | schedulePlan.ts |
| 内容 | trim后1—2000 Unicode code point；名称非空、专家项目必须有效 | mocks/v2/schedules.ts |
| 执行等待 | 共用clock.sleep(250)；本页无后台自动调度 | mocks/v2/index.ts |
| 页面分页/刷新 | 配置与运行记录每页20；记录每700ms读取，卸载清理 | pages/V2SchedulesPage.tsx |
| 存储 | IDB version1/state/current，新增schedules/scheduleRuns，旧字段内存normalize | mocks/v2/repository.ts |

### 功能规则与测试文档对照

| 实现 | 对照 | 处理 |
|---|---|---|
| 保存/启停只改计划，启停明确目标；等值不增revision | 01/04/07 | 一致 |
| 三类配置投影及nextPlannedAt、暂停优先、等时有效 | 02/03 | 一致，待测试核实 |
| runSchedule原子建立独立task/message/draft/run/记录；冻结config | 05/08/11 | 一致 |
| 以origin=schedule拦截申请/预订/建单，回答需用户确认，无OfficeAction创建 | 06 | 一致 |
| request幂等优先于revision/暂停；同键异参拒绝 | 07 | 一致 |
| 首事务回滚；运行完成失败同步ScheduleRun；中断关联记录；重新模拟新会话 | 08—10 | 一致，持久失败二次写也失败时保留最后running，界面行为待独立验证 |
| 弹窗保存失败保输入、冲突重读版本保输入、未保存放弃确认 | UI02/05/06 | 一致，待页面验证 |
| 表格内部横滚、弹窗固定操作栏、移动布局 | UI01/07/08 | 待三尺寸独立核实 |
| 页面历史700ms轮询、20条分页 | 清单长历史、刷新状态 | 实现细节，不新增业务范围 |

无Agent工具或提示词；无新增用户业务取舍。待用户定：无。实际验收结果与缺陷写 `.sdd/test-reports/test-T-012.md`。

### 首次验收结果补记

FAIL，详见 `.sdd/test-reports/test-T-012.md`：UI06异步还焦、TC2持续存储双失败可见反馈、UI01原型状态圆角/概览底色三项需改代码。其余原12业务测试和旧86逐项通过证据、三尺寸界面分项见报告；新增三份最小复现均确认红灯。没有待用户定的新产品规则。
