# v2.9.2 正式版

本轮修复 issue #15（听书源专辑搜索），并改进 vivo OriginOS 原子岛接入。

## #15 听书源搜索不到歌单/专辑

- 根因：MusicFree 听书插件声明 `supportedSearchType: ['album']`，运行时固定调用 `plugin.search(..., 'music')`，所以只返回空；专辑也没有接入「歌单」页。
- 运行时改为读取 `supportedSearchType`：
  - 只有声明 `music` 才注册 `tracks.search`
  - 声明 `album` / `sheet` 时注册 `playlists.search`
  - `playlists.get` 按类型调用 `getAlbumInfo` / `getMusicSheetInfo`
  - 兼容 `musicList` / `data` / `list` 返回结构
- 搜索页标签改为「歌单/专辑」，输入提示改为「输入歌单或专辑名称」。
- 验证：album-only 听书插件替身可搜索出「测试听书专辑」，进入详情显示章节「第一集」；原有 MusicFree 回归全部通过。

## vivo 原子岛

- 保留并导出 `MediaBrowserService`，继续为 OriginOS 桌面/锁屏原子随身听提供控制、进度和 LRC 歌词。
- 新增 `VivoIslandNotifier`：在 vivo/iQOO + Android 15+ 上尝试注册 `TRAIN` 场景并发送 SuperX 本地卡片：
  - `notification.superx.template=1`
  - `capsule` + `island` 双字段
  - 左岛歌名/封面，右岛当前歌词胶囊
  - `changedRecord` / `newNode` / `displays` / `clickResp`
- 诊断会写入运行日志：`vivo scene status TRAIN=...`。
- 边界：vivo 原子通知是“邮件申请 + 白名单 + scene 分配”制；未获 vivo 授权的包，系统会静默忽略顶部原子岛卡片。桌面原子随身听卡片不受该白名单影响。

## 验证

- `npm run build` 通过。
- `test-musicfree-album-search.mjs`、`scripts/test-musicfree.mjs` 通过。
- `gradle :app:compileDebugJavaWithJavac` 通过。
- APK 内确认包含专辑搜索、SuperX 字段与 vivo 场景诊断。

## 产物

- `CeruMusic-Mobile-v2.9.2.apk`
- 包名 `com.ceru.music.mobile`
- versionCode `24096`
- versionName `2.9.2`
- 签名证书 SHA256：`f8059b18bc542dd99f974e1c46987e9a03bcc4f2e9d6a2e989b9857c3d129c9e`

## 边界

- 没有 vivo/iQOO 真机自动化环境；顶部原子岛能否显示最终取决于 vivo 场景白名单/系统授权。
- 未实现 vivo 官方要求的邮件申请、商店上架、需求与 UI 评审流程。
