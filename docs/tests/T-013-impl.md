## 第3次：retry2 终态焦点独立复验（2026-12-07，HEAD ef1a329）

本轮派发修复仅 V2Dialog.tsx；mocks/v2/index.ts 是 T014 原子性变更，保留、不归因于本修复。配置、模型、超时、存储及 Agent 均无变化；纯 simulation、隔离真实 IndexedDB。

- 候选控件新增 tabIndex>=0 与 :disabled 排除，负 tabindex 标题与禁用控件不参与普通控件循环。
- 当前焦点不在候选数组（程序聚焦标题或 Chrome 可聚焦滚动正文）时，以 compareDocumentPosition 找 DOM 顺序相邻控件，无相邻则首尾循环。
- 既有首尾循环、Escape 与 opener 还焦保持。对照 UI06/T014 UI-K 留在模态、遍历全部控件和还焦：规则一致，实际结果见独立报告。无新增产品限制或待用户定项。
- 原 t013 测试/文档及 t012 复现与 HEAD 无 diff；t014 原终态复现不修改。旧完整业务/视觉证据仅复用未受影响部分。独立复验PASS：原复现通过，三尺寸27组完整遍历及6条终态通过；T013 22例通过，全量134通过/7旧环境失败/1跳过，另navigation初始化缺浏览器；type/lint/build/diff通过，详见最新报告。
- 首次追加实现记录时工作目录误在 frontend，文件未写入；随后立即在项目根补齐。原复现已启动，之后的扩展验收在此记录后执行。

---

## 第2次：retry1独立复验（2026-12-06，基线eafe9f5，单文件修复）

唯一业务变更V2TicketsPage.tsx，SHA256 bf8688c60a2ce06b1db901d6fc80a5d6dae6e01b7015449d1ebef8ce3e7db915；其余6个冻结文件与首验SHA一致。原测试与两复现文件SHA全部一致。

- 配置、runtime、CSS、公共Dialog未改，首验配置与无Agent边界沿用。
- updateFilters统一去除undefined，保留ownerId=null的未分派含义，解决合法筛选/清除被服务拒绝。
- 核实表单新增verifyDevice及来源选择、临时名称/编号；设备目录限本项目；传入verifyTicketDevice的device来自表单。
- 身份规范化按kind/catalogId或临时name/number trim判断；同身份保留本地未保存进展，不同身份执行populate清当前结果/恢复/文件输入，服务继续重置持久状态；原历史不删。
- dirty退出、错误保输入、异步还焦仍走原有Dialog/run流程，需复验直接影响路径。
- 以上规则与已确认契约一致，无待用户定项；独立结果PASS：原4复现包含在123/123串行回归中通过，三尺寸15项直接影响检查通过，type/lint/build通过。首次定向核实例登录加载超时由完整回归同例通过覆盖，详见报告。

---

# T-013 手动运维工单实现记录

## 第1次：首次独立验收（2026-12-06，基线 eafe9f5）

测试文档：T-013.md。此前T013-17仅修正OfficeMutation字段读取，不计业务retry。验收对象为派发冻结7文件：types/tickets.ts、types/v2.ts、mocks/v2/tickets.ts、mocks/v2/index.ts、pages/V2TicketsPage.tsx、pages/v2-tickets.css、pages/V2Page.tsx。

### 配置与Agent

V2 simulation；无真实模型/提示词/付费工具。沿用createV2Services、真实IndexedDB version1 state/current、现有clock与beforeCommit faults。界面列表page_size=20；服务允许1—100；无新增上传大小或数量限制，附件仅元信息。默认两项目各2设备3人员，目录由ticketCatalog可替换；新库不预置工单。验收Node24、Chrome channel chrome，随机端口及独立UUID库。

### 程序规则对照

| 代码规则 | 测试文档 | 处理 |
|---|---|---|
| 五工单状态、三恢复状态、普通优先级默认；正式初始核实、临时待核实 | 01—06 | 一致，待执行断言 |
| 全写动作request去重、expectedRevision、同事务事件；关闭三个条件 | 05/12—14 | 一致，待执行断言 |
| 项目人员范围、转派双方原因、取消确认和终态锁定 | 02/07—09 | 一致，待执行断言 |
| edit身份变化重置核实恢复结果，旧快照保留；处理中项目锁定 | 10—11 | 一致，待执行断言 |
| 文件仅元信息追加、不下载；旧IDB只读归一化，损坏非空对象报错 | 18 | 一致，待执行断言 |
| UI createOnly复用同表单，设备回答显示入口，办公无自动工单 | 17/UI07 | 待独立实际交互核对 |
| UI列表可选filters以undefined清除；服务枚举Object.entries后拒绝undefined | 01/UI01/UI04 | 疑点：需实际验证，不能以服务单独通过代替页面筛选 |
| 核实UI只显示当前设备和确认按钮，修正通过编辑基本信息 | 03/10/UI03/UI04 | 服务具备修正核实，核实表单与契约“支持修正/关联”需实际核对 |
| 原型56px/24px模态高度、6px徽标、表格padding14/19px 20px | UI01—06 | 静态取值大体一致，实际颜色/密度/焦点另行检查 |

尚无待用户定产品取舍；实际缺陷与逐项结论写入独立验收报告。本记录不代替执行结果。

### 首次执行结论

18业务及旧101服务均通过；type-check/lint/build通过。两项改代码：合法筛选和清除条件报错；核实弹窗未提供契约要求的修正/关联输入。未改变原验收预期，无待用户定产品取舍。独立报告`.sdd/test-reports/test-T-013.md`，所有实际UI路径、限制及完整失败样本见报告。
