# T-010 办公补充、修改、取消与明确确认办理 实现记录

## 第2次：修复复验 retry1（2026-12-06，基线 cb2bb4d）

当前冻结改动仅 `frontend/src/pages/V2OfficeCard.tsx` 的错误展示：unwrap保留错误码而不透传诊断message；perform按错误码与“保存信息 / 确认办理 / 取消办理 / 读取事项”映射中文。配额、版本冲突、未找到、字段校验保留专属提示；其他错误提供操作失败与重试/重新打开对话步骤。示例范围说明、事务及确认契约未变。没有新增配置、模型或工具，没有“待用户定”。程序约束处理：首次FAIL文案项为**改代码，retry1独立复验通过**。

复验范围：原三个入口的稳定复现、UI05三尺寸故障回滚与恢复、原17条服务测试和旧49条回归、type/lint/build。原测试断言与测试文档不改；经编排器明确同意，临时执行副本只调整证据目录或服务器随机端口，执行后删除。独立证据保存 `.sdd/test-reports/t010/retry1/`；开发可能覆盖默认copy-repro/independent下的输出，本次不将其作为Tester证据。

复验结果：**PASS**。原三入口3/3；UI05在1440×900、1024×768、390×844共3/3；服务原17+旧49共66/66、0跳过；type/lint/build退出0。新提示为“保存信息 / 确认办理 / 取消办理未完成，请重试；如仍失败，请重新打开本对话核对事项状态。”；故障后无半条结果，配额输入保留、冲突重读保留输入及重试通过。证据与来源归属见retry1/evidence-manifest.json；原测试文件执行前后SHA256一致，临时副本已删除。首验UI01—04未受本次文案修改影响，保留首验结论，本轮未重跑。

---

首次验收结果：FAIL，唯一确认问题为保存/确认/取消失败的内部文案“模拟保存失败”直接显示。原17条服务断言和旧49条回归、类型/lint/build、三尺寸正常流程/键盘/布局均通过；故障事务/恢复通过但展示约束失败。处理分类：**改代码**，不是改测试文档或待用户定。证据与完整复现见 `.sdd/test-reports/test-T-010.md`，稳定复现 `frontend/tests/t010/T010-AC041-failure-copy-repro.mjs` 三路径均失败。

## 第1次：首次独立验收（2026-12-06，基线 cb2bb4d）

测试文档：`docs/tests/T-010.md`，用户已确认。Tester 独立阅读代码后补充，以下为实现事实，不以开发自验代替验收。当前工作区冻结；实际验收结果见 `.sdd/test-reports/test-T-010.md`。

### 配置

| 项 | 实际值 | 位置 |
|---|---|---|
| 运行与持久化 | V2 simulation adapter；正式库 ai-assistant-v2，IndexedDB state/current，版本1；测试随机独立库 | services/v2.ts、mocks/v2/repository.ts、pages/V2Page.tsx |
| 处理阶段 | scope/retrieve/compose；默认每阶段180ms；原clock.sleep(250)保留；办公retrieve跳过 | V2Page.tsx、mocks/v2/index.ts |
| 故障注入 | beforeCommit与runBeforeComplete；OperationError/QuotaExceededError映射INVALID_STATE/STORAGE_FULL；指定请求一次性消费 | mocks/v2/faults.ts、index.ts |
| 上限与格式 | 任务文字1—2000 code points；办公数量/人数有限正整数，容量有限正数；严格日期/HH:mm；结束晚于开始；无额外容量/库存/预约日期范围限制 | mocks/v2/index.ts、office.ts |
| 网络/模型 | 无模型、无温度/提示词/工具循环、无真实OA/解析/调度；原演示身份 | 已确认方案、正式工厂 |

### 功能中的规则

六场景及字段按契约映射；空白归null、undefined保持、未知字段拒绝。入职跟踪/制度导航齐全直接查询；四申请/预订齐全待确认。知识提示词优先；单独“办公”仅在当前任务唯一未结束物料事项只缺purpose时补齐；send.office显式指定归属及版本，compose二次校验。

OfficeAction与OfficeEvent、request缓存和Task更新时间同事务；每次事件为完整快照。确认用confirmationRevision，成功后保留原token，重复确认返回原事件/编号。取消保留cancelledFromRevision；成功/取消不可改。officeSignature包含方法名及稳定键序，undefined/省略同义，非有限数字独立编码。旧状态读时补空容器；工单opaque记录原样保留并真实计数。

页面回答内使用V2OfficeCard；表单保存后出现汇总，修改使用原生Dialog，取消编辑/离开页面有dirty确认，取消办理有明确确认框。成功/取消展示只读信息与历史；示例标识不出现“模拟”。新增v2-office独立样式，手机主操作整行；错误就近展示和聚焦，版本冲突可重新读取并保留输入。

### 程序约束对照

| 测试约束 | 代码处理 | 初始处理分类 |
|---|---|---|
| 六场景字段/校验/两查询四办理 | office.ts schemas/fieldsFor/settle | 一致，待执行确认 |
| 当前任务归属及知识问答优先 | intent/checkUpdate与send preflight | 一致，待执行确认 |
| patch省略/清空/无变化与确认版本 | update/settle/revision/confirm | 一致，待执行确认 |
| 同键同参、异方法/异参、并发终态唯一 | officeSignature、write、单一IDB事务 | 一致，待执行确认 |
| 历史不可变、刷新、失败无半条 | record快照、readTask、beforeCommit及compose | 一致，待执行确认 |
| 不写设备工单 |办公代码无工单变更；repository真实计数 | 一致，待执行非零哨兵 |
| 页面表单/确认/取消/dirty/焦点/三尺寸 | V2OfficeCard、V2Page、v2-office.css | 需独立浏览器逐项核对，不能仅凭代码判通过 |
| 自然措辞与示例真实性 |固定示例结果、未调用真实系统 | 一致；无新增产品选择待用户定 |

未发现增加企业审批人、真实权限、库存、房间冲突或强制“目标容量更大”等范围外规则。首次审核无“待用户定”条目；测试预期未放宽。
