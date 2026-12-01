浏览器完整操作、AC映射、证据及手工路径见 ../../../docs/tests/T-005.md。自动测试需 vitest + playwright 和 Chromium；由 Developer 建立 npm test=vitest。测试使用5199上的隔离 simulated 实例，不自动启动服务。全部手工项和真实闭环仍是必需门禁。

从 frontend 目录运行，默认使用 Playwright bundled Chromium：

```sh
npm test -- --run tests/t005
```

使用本机已安装的 Google Chrome（无需下载 bundled Chromium）：

```sh
T005_BROWSER_CHANNEL=chrome npm test -- --run tests/t005
```

`T005_BROWSER_CHANNEL` 只选择测试浏览器，不是业务配置；未设置时保持原默认行为。运行前须启动上述隔离 simulated 服务。
