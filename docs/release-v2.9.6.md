# v2.9.6 正式版

本轮修复 issue #29 与 #30。

## #29 账号授权后无法登录

- **OAuth 回调地址归一化**：部分系统浏览器/启动器会把自定义协议改为大写或追加尾部 `/`（如 `CERUMUSIC://Login/callback/?code=...`），旧逻辑严格匹配导致回调被忽略。现在统一归一化为 `cerumusic://login/callback` 后再校验与交换授权码。
- **授权 URL 尾部截断**：将 `resource` 参数提前，并在 URL 末尾追加 `ui_locales=zh-CN`，避免浏览器/启动器截断或追加斜杠导致 `invalid_target`，同时默认显示中文授权页。
- **应用内 OAuth 页面兼容**：`OAuthActivity` 增加 `onReceivedError` 中的自定义协议回调捕获，兼容部分系统 WebView 不通过 `shouldOverrideUrlLoading` 回传重定向的情况，并支持 `/callback/`。
- **Activity/WebView 重建后恢复登录**：原生层新增 `consumeAuthCallback` / `clearAuthCallback`，收到授权码时先持久化；应用启动或回到前台时自动读取并完成登录，不再因页面被系统回收而停在“已授权但未登录”。
- **重复点击登录**：登录流程去重，避免连续点击打开多个授权页导致 `state` 被覆盖。
- 回调缺少授权码或恢复失败时显示明确错误提示，不再静默失败。

## #30 歌单搜索结果不全

- 根因：v3 QQ 音乐等插件的 `playlists.search` 返回空，实际歌单搜索能力位于 `tracks.search({ kinds: ['playlist'] })`。
- 歌单/专辑搜索现在同时尝试 `playlists.search` 与 `tracks.search(kinds=['playlist'])`，按资源标识合并去重结果。
- 分页游标改为按请求来源分别保存的 JSON 映射，两路搜索结果各自的 `nextCursor` 都能继续加载。
- 某一来源成功返回空结果时不再误报错误；加载更多全部失败时保留已有结果与游标。

## 验证

- `npm run build` 通过。
- Android Java 编译 `:app:compileDebugJavaWithJavac` 通过。
- `test-issue29-auth-callback.mjs`：大小写/尾斜杠回调、授权 URL 参数顺序、重复点击登录、原生持久化回调恢复、启动恢复、原生接线检查全部通过。
- `test-playlist-search-fallback.mjs`：v3 歌单搜索回退到 `tracks.search` 与第二页分页通过。
- `test-account-session.mjs`、`test-account-cloud.mjs`、`test-auth-callback-ui.mjs`、`test-source-groups.mjs`、`test-lyric-timeline.mjs`、`test-format-parsers.mjs`、`test-musicfree.mjs`、`test-ui-races.mjs`、`test-runtime-http-cancel.mjs`、`test-built-dist-smoke.mjs`、`test-webview-recovery.mjs`、`test-browse-resource-ref.mjs`、`test-lx-playlists.mjs` 以及 issue #26/#27 回归通过。
- Android 14 模拟器（debug 构建）实测：本地模拟 OAuth 页通过 `POST → 302 → cerumusic://login/callback?...` 跳转，`OAuthActivity` 正确截获回调并持久化；返回应用后启动恢复逻辑成功读取并处理该回调。

## 产物

- `CeruMusic-Mobile-v2.9.6.apk`
- 包名 `com.ceru.music.mobile`
- versionCode `24100`
- versionName `2.9.6`
- 签名证书 SHA256：`f8059b18bc542dd99f974e1c46987e9a03bcc4f2e9d6a2e989b9857c3d129c9e`

## 边界

- 本轮未使用真实澜音账号完成线上授权码交换；真实账号登录、云端歌单读取仍需安装后真机确认。
- 歌单搜索回退依赖插件实际提供 `tracks.search` 的 `playlist` 搜索能力；只支持 `playlists.search` 的插件保持原有路径。
