## 2026-12-07 第9次 Tester：滚动跟随修复复验

基线 e49f1c9 + 工作区。唯一 T007 业务变化：frontend/src/pages/V2Page.tsx 的消息/运行/办公事项更新定位由 useEffect 改为 useLayoutEffect；保留 follow.current 阅读意图、40px 阈值与查看最新回复入口。没有新增模型、工具、提示词、重试或存储配置。信封、模拟标识、请求去重、版本冲突、发送参数及分页约束均未改，处理=一致；未新增待用户定规则。index.ts 为另属 T014 原子性修复。代码注释关于 scroll anchoring 的解释尚无事件打点证据，不当作已证实根因；本轮独立验证现象及布局阶段定位的修复效果。测试文档与原断言未改。

## 2026-12-04 推荐列表独立局部复验（第6次派Tester）
基线72c140cf加工作区。仅本轮V2Page.tsx推荐markup及pages/v2.css样式变化：白底、无圆角描边、行间1px #e5e7eb、16px #707782、专家12px浅灰胶囊、固定右侧箭头；hover及focus规则保留。模型/工具/持久配置无新增；程序约束一致，无待用户定。

## 2026-12-04 用户批注返工独立复验（第5次派Tester）
基线72c140cf + 工作区。V2Page/v2.css移除重复文案及专家控件、模式发送同组、推荐整行、账户菜单与可折叠侧栏；fixtures补齐办公5推荐，mock办公申请明确未开放未提交。模型/工具无，上传限制与持久契约未变。程序约束一致，仅视觉测试按用户授权同步，无待用户定项。

# 第4次 Tester：焦点复验（2026-12-04）
基线72c140cf加工作区。V2Page关闭菜单回焦点、Escape处理及aria-expanded；v2.css移动关闭侧栏visibility:hidden，打开visible，附件label focus-within双蓝环。程序信封、请求去重、范围与持久配置无变更，处理=一致；无待用户定。仅复验原焦点失败及直接响应式路径，复用前轮业务证据。

# 第3次 Tester：复验（2026-12-04）
基线72c140cf加工作区。专家选中排序置顶，默认叠放及hover/focus展开、标题与移动端布局更新。服务配置及程序契约未变，处理=一致；无待用户定。

# 第2次 Tester：复验（2026-12-04）
基线72c140cf1eb124c9c1f49499f00a1efe41ca235b，加工作区修复。
差异：V2Page editText统一手输/SOP/确认替换的sessionStorage缓存；editMode缓存模式，loadDraft恢复；save/send成功清缓存。main保留旧hash及/legacy。配置与adapter规则未见本轮新增变更。原AC129复现已独立通过，模式刷新deep保留。程序约束处理=一致；视觉卡片实现偏离确认原型，处理=改代码。无待用户定。

# T-007 实现记录
## 第1次：首次验收（2026-12-04）
基线72c140cf1eb124c9c1f49499f00a1efe41ca235b；测试文档T-007.md。
配置：simulation默认；数据库ai-assistant-v2，schema 1单state对象仓库；模拟等待250ms，UI轮询300ms；文字trim后1—2000 Unicode码点，附件5件/20MiB。位置frontend/src/{main.tsx,pages/V2Page.tsx,mocks/v2/index.ts,mocks/v2/repository.ts}。
无模型、Agent工具或提示词。固定场景与演示凭据在mocks/v2/fixtures.ts。公司级销售360，黄龙120；经营按历史最先匹配的指标与时间过滤。文档签名、UTF8、空白检查在adapter。事务统一保存请求缓存和全部状态，异参请求拒绝、revision冲突拒绝。刷新把其他owner处理中运行标记interrupted。
程序约束：信封/模拟标识、标识关联、去重、版本、发送范围与分页一致；运营输出只提供总计文字，具体界面表现待验收。UI草稿输入先存sessionStorage，离开动作save写IndexedDB；模式与SOP操作仅更新React状态，需要独立刷新核对。新增规则：历史只读取前100条；旧入口/legacy保留。附件格式按扩展名及头部签名校验，不执行真实解析。

验收发现：SOP确认替换仅setText，sessionStorage保留旧草稿；刷新loadDraft优先读旧sessionStorage。与T007-09刷新保留草稿不一致，处理=改代码。不得判为待用户定。


## 2026-12-04 第7次Tester：推荐间距局部复验
仅v2.css推荐行padding上下20→10px、min-height64→48px，左右12px不变；程序契约和模型配置无变化，无待用户定实现条目。独立795/390截图及计算样式验证PASS，证据见spacing-results.json及本轮报告。

2026-12-04 第8次Tester字体局部复验 PASS：派发前产品对话不可见；Node24/Chrome独立上下文复用5202/v2，T007-14在795×805和390×844实测提示词14px、专家标签12px、padding10px 12px、min-height48px、行高53—54px，实际查看两截图无文字/标签/箭头挤压及行内/整页横溢；证据.sdd/test-reports/t007/font-{795,390}.png、font-results.json及font-review.mjs；本次仅字体视觉范围，其他业务AC、交互、长文和质量检查未重跑且不扩大PASS范围，未改业务/tasks/原测试、未停止服务或清用户数据，无待用户定实现条目，手册条目建议将推荐字体核对值更新为14px。
