# v2.8.4 正式版

修复音源下载、歌单打开和播放取链中相互牵连的解析问题，并把三种音源格式的导入解析拆开。

## 音源市场

- MusicFree 仓库改为无版本文件名后，目录仍按旧文件名推导 ID，导致 QQ 音乐等音源提示「目录和文件 ID 不一致」。现在目录与下载文件使用同一套平台 ID，QQ 音乐 v1.9.38 可正常出现在「常用平台」并进入安装确认。
- MusicFree 条目重新按平台归类，修复「常用平台 0 个插件」和作者、说明显示为空的问题。
- LX 音源改读仓库的 `lx-list.json`，不再写死已 404 的 `five-source-lx.plugin.v1.6.0.js`；五源合一更新到 v1.6.4。

## 歌单与播放

- 从音乐馆或发现页进入歌单/榜单时，保留完整的资源 ref（包括插件私有字段）。MusicFree 歌单不再因为丢失 `ref.data` 而报「该条目无可用歌单详情源」。
- 从澜音文件、同步快照或旧队列恢复的歌曲缺少 MusicFree 私有字段时，会按 LX 元数据或歌曲标题/歌手补建条目，避免把空对象直接交给取链接口。
- 取链音质使用运行中插件声明的实际音质名，不再用可能过期的目录快照决定参数。

## 导入方式

- 添加音源弹层增加格式选择：自动识别、澜音 v2、洛雪 LX、MusicFree。
- 选择错误格式会直接提示，不会把澜音脚本当成 MusicFree，也不会把 LX 脚本当成澜音。
- 本地文件与 URL 均可使用格式选择；MusicFree 订阅 JSON 仍会逐项获取并确认权限。

## 解析拆分

- 新增 `formats.ts` 统一但分格式的准备/校验入口。
- Ceru 目录、MusicFree 订阅、LX 目录分别由 `catalog.ts`、`musicfree-catalog.ts`、`lx-catalog-list.ts` 解析，单一仓库格式变化不再改坏另外两种。

## 验证

- `test-format-parsers.mjs`：无版本文件名 ID、分类、作者、LX 目录代理链接、三种格式互斥校验通过。
- `test-browse-resource-ref.mjs`：真实 Browse 页面打开歌单时 `ref.data` 保留，歌单曲目成功加载。
- `test-import-format-chooser.mjs`：显式格式选择与错误提示通过。
- `test-live-market-sources.mjs`：实时读取 GitHub 目录和文件，QQ 音乐目录 ID/版本与下载文件一致，五源合一实时下载 v1.6.4。
- `test-live-market-ui.mjs`：MusicFree 市场实时显示 QQ 音乐 v1.9.38 且详情可打开。
- Web 构建、Capacitor sync、Android Release 构建通过。

## 产物

- `CeruMusic-Mobile-v2.8.4.apk`
- 大小：7,864,366 字节
- SHA256：`fb2aa5d3a39b43c5dd5aaabe57d927d7f0a892d1a467c431497dfd273669edf9`
- 包名 `com.ceru.music.mobile`，versionCode `24088`，versionName `2.8.4`
- 签名证书 SHA256：`f8059b18bc542dd99f974e1c46987e9a03bcc4f2e9d6a2e989b9857c3d129c9e`

## 边界

- 「聆听音源(赞助版)」等第三方付费音源的上游 500/no URL 无法由本应用修复；本版只保证不再向插件传入空歌曲对象，并把错误原样显示。
- 未在实体手机复测完整播放；市场与歌单验证来自真实 Vue 页面和实网目录/文件请求。
- Android 模拟器未在本轮启动；APK 构建通过不等于实体手机验收。
