# v2.9.0 正式版

本轮修复 issue #19、#20，一个问题一个改动。

## 修复：v3 插件排行榜/歌单页无法加载（#19）

- `src/core/plugin/v3-sandbox.ts` 的 `post()` 在 `postMessage` 前增加与 v2 相同的 `cloneValue()`。
- Vue 响应式 Proxy（如 `categories` 里的 `category.ref`）不再因结构化克隆失败抛出 `postMessage could not be cloned`。
- 覆盖 invoke / send / rpc-result / init 等所有宿主发往 iframe 的消息。

## 新增：歌单/榜单整体收藏（#20）

- 音乐馆歌单、排行榜详情工具栏新增「收藏歌单 / 收藏榜单」按钮。
- 收藏时按 `nextCursor` 自动翻页，最多 100 页，按插件/平台/曲目 ID 去重后整体写入本地歌单。
- 完成后提示「已收藏到我的歌单：名称（N 首）」；切换音源或歌单时按钮状态自动重置。
- 收藏结果为普通本地歌单，可继续重命名、下载全部或删除。

## 验证

- `npm run build` 通过。
- v3 sandbox Proxy 入参：`PASS v3 postMessage cloneValue proxy args`。
- v3 音乐馆歌单精选与排行榜 UI：正常渲染，无 `could not be cloned`。
- v2 歌单跨页收藏：两页 3 首，成功保存 3 首并显示「已收藏」。
- v3 榜单跨页收藏：两页 3 首，成功保存 3 首并显示「已收藏」。

## 产物

- `CeruMusic-Mobile-v2.9.0.apk`
- 包名 `com.ceru.music.mobile`
- versionCode `24094`
- versionName `2.9.0`
- 签名证书 SHA256：`f8059b18bc542dd99f974e1c46987e9a03bcc4f2e9d6a2e989b9857c3d129c9e`

## 边界

- 收藏走当前音源提供的分页接口；音源本身不返回完整列表时，只能收藏已返回的曲目。
- 本轮完成浏览器端回归与构建验证，正式包需 Android 安装启动复验。
