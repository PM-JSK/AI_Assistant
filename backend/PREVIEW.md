# 本地真实预览
前端 http://127.0.0.1:5199 ，登录 admin / admin。
从项目根启动：
```sh
.venv/bin/python backend/scripts/serve_preview.py
```
从 backend 目录启动可用：
```sh
../.venv/bin/python scripts/serve_preview.py
```
真实模型配置安全读取 backend/.env；独立业务库 backend/data/real-preview.db。
演示资料原文为 backend/demo/preview-demo.md，不代表企业真实制度。
模拟历史保留在原 dev-t005-ui.db，不复制到真实库。
预算使用唯一共享账本 backend/data/test-it-helpdesk/dev-real-t001.budget.db。
启动参数 --budget-limit 默认 1.00 元，是含既有费用与冻结的累计上限，不是新增额度。
不自动扩大；用户总授权仍为3元，调整须由操作方明确进行并保留后续验收额度。
