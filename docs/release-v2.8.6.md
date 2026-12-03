# v2.8.6 正式版

修复插件以对象形式提交 JSON 请求体时被发送成 `[object Object]`，导致汽水音乐等接口返回空/非 JSON 的问题。

## 修复

- 插件 Host 的 `http.request` 现在会把对象请求体序列化为 JSON，并补上 `Content-Type: application/json`；`URLSearchParams` 继续按表单发送。
- MusicFree 兼容层的 axios 适配器同步修复：对象 `data` 不再被 `String()` 成 `[object Object]`，表单对象按 `application/x-www-form-urlencoded` 发送。
- 汽水音乐搜索改走可用的抖音开放接口后可以正常返回结果；官方 `api.qishui.com/luna/search/track` 目前对普通请求返回 HTTP 200 空 body，属于上游限制。

## 验证

- 新增 `test-json-body.mjs`：Ceru 插件和 MusicFree 插件提交对象请求体时，实际收到 `application/json` 且内容为合法 JSON。
- 新增 `test-qishui-search.mjs`：实际安装仓库汽水 MusicFree 音源，搜索「反乌托邦」返回 20 首结果。
- `test-musicfree.mjs`、`test-lx-enable-toggle.mjs`、`test-market-install-uninstall.mjs` 等既有回归继续通过。

## 产物

- `CeruMusic-Mobile-v2.8.6.apk`
- 大小：7,864,836 字节
- SHA256：`740f1f2f13b5d91d3ef2b8de14450e26a247c9a828c0dd48ce3313777dc8cb62`
- 包名 `com.ceru.music.mobile`，versionCode `24090`，versionName `2.8.6`
- 签名证书 SHA256：`f8059b18bc542dd99f974e1c46987e9a03bcc4f2e9d6a2e989b9857c3d129c9e`

## 边界

- 「聆澜音源(赞助版)」若自身仍使用失效的汽水官方接口，需要作者更新；本版修复的是宿主错误序列化请求体的问题。
- 仓库内 MusicFree 汽水音源已验证可用；如付费音源仍失败，可在音源市场安装 MusicFree 汽水音乐并切换来源。
- 本轮未在 Android 实体手机复测。
