# T-005 实现记录

## 第1次：首次独立验收（2026-12-01，基线e490176）
测试文档：T-005.md。实际指纹见 `.sdd/test-reports/T-005/tester-fingerprints.json`。

### 配置与功能
React19、React Router7、Axios、Vite6、TypeScript；API相对/api、timeout10000ms、withCredentials；任务轮询2000ms；输入trim后1—2000 Unicode码点；请求未知结果保留同UUID；中文composition及结束500ms抑制Enter；底部40px内跟随；输入上限240px。位置：frontend/src/services/api.ts、pages/TaskPage.tsx、style.css。
后端与Agent未改动，本次不引入工具/提示词；沿用T001—004的已验记录及现有真实模型预算约束。

### 程序约束对照
|实际规则|测试约束|处理|
|---|---|---|
|cookie认证、401事件清身份|Session|一致，待浏览器实测|
|首条POST tasks，后续POST messages，UUID|创建与幂等|一致，待故障实测|
|GET tasks/detail，按messages展示并恢复active_job|历史与Job|一致，待持久实测|
|预留页标题/空白、旧锚点回task|导航|一致，待视觉实测|
|is_simulated徽标，来源折叠|Job展示|一致，待实测|
|知识库本轮仅导航空白|T006完整知识维护|按任务范围不扩展|

测试环境复核仅修改了浏览器channel选择，主会话明确派发授权，断言保持不变；其他测试文件本轮未修改。

### 首次验收发现
B06失败恢复：终态active_job=null且user.job_id=null，前端无法定位failed作业。处理：改代码（需前后端关联信息），见test-T-005.md；无新增产品待用户定。

## 第2次：正式复验（2026-12-01，e490176 + store持久关联修复）
唯一业务变化：Store.read(task)按account/task过滤Job，以payload.message_id补用户DTO.job_id；数据库用户FK与助手唯一约束不变，终态不进入active_job。模型配置/提示词/工具均无变化。规则对照：B06错误恢复关联改代码完成，正在真实SQLite及浏览器复验；指纹reverify-fingerprints.json。

第2次结果：B06真实SQLite+重启+浏览器恢复通过；20后端/2前端通过。最终无已知程序失败，真实OS中文IME未验证，整体BLOCKED；详见test-T-005.md第2次。

## MVP范围接受后的结论更新（2026-12-01）
用户原话：“mvp版本当前的功能和界面交互已经够了，下个版本再做界面优化和完善整体功能。继续”。据编排器派发，T005受限PASS：既有程序/浏览器/真实证据有效，B06已修复；真人OS中文IME仍未验证，移至下版风险，不称通过。本次仅文档更新，不改业务、服务或任务状态，无新增费用。
