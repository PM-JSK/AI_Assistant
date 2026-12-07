# T-014 五模块集成实现记录

## 第2次：最终工作区复验／仅缺验收恢复（2026-12-07）

基线HEAD `51cb892ef01aa7c1d51a92faad807f89c4570a69`，加原T014未提交`mocks/v2/index.ts`差异（SHA a299ce0ed7d304ef79f4f4369a2ee4f38ffc0becdb8a0161df14ac8ac7cadefe，未变）。测试标准/原9测试/两复现SHA与首次冻结一致。本轮不改变业务或测试。

仅补变化：T007提交ef1a329将跟随定位从useEffect移入useLayoutEffect，保留用户主动上翻与最新按钮规则；T013提交51cb892在共享Dialog过滤不可聚焦/禁用控件，对标题及原生可聚焦滚动正文按DOM前后顺序确定目标并循环，保留控件可达性。均与原UI-K要求一致，无新增产品规则、无待用户定。runtime、fixtures、故障注入、容量限制、模拟边界等沿第一轮。

验证安排：先执行原两复现；实际最终工作区运行T014与V2 T007—T013串行回归/质量检查；三尺寸复核对话滚动与共享模态直接影响路径。完整业务UI/故障/清库/量化依派发沿用首验独立证据，明确本轮与沿用边界。旧T005/T006默认Chromium缺失问题单列，不声称通过。


### 最终复验回填

PASS：原两失败复现先跑2/2通过；最终T007—T014串行17文件134/134通过（原9+旧123+两复现），type-check/lint/build/diff-check通过。三尺寸共享Dialog27组全部启用控件正反Tab可达、6终态首次ShiftTab均返回列表；三尺寸主动上翻保持，恢复/近底下一回答/历史重开均gap0，刷新保留9回答与草稿、来源一致。冷库STORAGE_FULL整State相等，同键恢复completed/1来源/8库。首轮未受影响完整业务UI/故障/清库/量化依派发沿用，所有AC/TC覆盖见最终报告矩阵。

测试标准、原9、两复现、index.ts冻结SHA均未变；本轮只写实现记录/报告证据，没有待用户定。原FAIL历史保留。最终报告`.sdd/test-reports/test-T-014.md`；新证据`.sdd/test-reports/t014/final-51cb892/`。旧MVP默认Chromium环境问题、真人IME/其他浏览器/真实外部系统及README V2启动缺项单列，无新业务失败。

---

## 第1次：首次独立验收（2026-12-07）

基线HEAD `e49f1c92a214c4de59728b23f314d4d2417c57d6`。测试文档`T-014.md`；唯一业务差异`frontend/src/mocks/v2/index.ts`，SHA256 `a299ce0ed7d304ef79f4f4369a2ee4f38ffc0becdb8a0161df14ac8ac7cadefe`。

### 配置与Agent

正式V2 simulation；真实IndexedDB生产名ai-assistant-v2（验收在独立上下文，服务测试随机库名）；三预置专家来自fixtures。无真实模型、温度、token配置或模型提示词；无外部工具调用。界面仍通过正式services工厂。执行器clock.sleep(250)，阶段钩子可注入；正式页面runProgress约180ms展示阶段。原有上传上限、范围、版本、办公/工单/定时业务配置未改。

### 功能差异

send受理事务前取消独立initializeKnowledge调用；受理成功后，只有usesKnowledge为真才在retrieve阶段初始化。普通请求键后缀`:knowledge`，定时后缀`:scheduleKnowledge`。避免未受理的send配额失败留下知识初始化或独立请求账本写入。普通知识与定时知识共用此路径；办公与问数不虚构知识调用。

### 程序约束对照

| 实现 | 文档要求 | 处理 |
|---|---|---|
| wrap返回成功/失败信封，QuotaExceededError→STORAGE_FULL，只有事务完成返回成功 | 原子保存及可恢复原因 | 一致，待运行验证 |
| write在事务内检查requestId/signature与revision；同参重放、异参拒绝 | 幂等、冲突不覆盖 | 一致，未改规则 |
| send受理原子写Task/Message/Run/requests；初始化移到已受理retrieve | 失败完整State不变 | 本次修复，待运行验证 |
| schedule恢复不原地retry，runSchedule建新会话，旧结果保留 | 文档经既有用户规则纠正 | 一致 |
| 来源快照按doc/version/chunk保存，提交前范围复核 | 版本全文一致 | 一致，未改规则 |
| 页面、示例标记、三专家、取消和持久化均沿T007—T013 | 导航及用户结果要求 | 未改界面，独立集成检查 |

无新增产品规则、无“待用户定”。测试文档及代码纠错已记录于T-014.md；本记录不宣称验收通过。

### 首次独立验收回填

原132自动通过，type/lint/build通过；冷库原子性及三尺寸UI业务恢复通过。当前总结果FAIL：UI-K工单终态ShiftTab落BODY、390恢复最新后下一轮回答距底165px。均定位到既有未改界面文件，非本次index.ts回归；报告`.sdd/test-reports/test-T-014.md`，已新增两个红复现测试供编排器归属处理。未改变冻结测试文档、原两测试代码或业务。
