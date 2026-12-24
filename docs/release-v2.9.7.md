# v2.9.7 正式版

本轮按 issue #3 的修复方案修复 OriginOS / vivo 原子随身听不显示、列表与收藏按钮不可用的问题。

## #3 vivo 原子随身听

- **服务绑定**：`onBind` 对标准 `android.media.browse.MediaBrowserService` 返回框架 binder；vivo 的 `com.vivo.musicwidgetmix.support.service` 绑定映射到标准 browse 路径，不再返回 `null`。
- **能力位**：`vivomusicmix.media.metadata.support_event` 由 `95` 改为 `4095L`，并写入 metadata、MediaSession extras 与浏览列表 MediaItem extras，启用收藏、循环模式及列表能力。
- **浏览列表**：补齐根节点和三个固定父节点 `vivomusicmix_current_list`、`vivomusicmix_favorite_list`、`vivomusicmix_local_list`；支持 `vivomusicmix_key_media_page` / `vivomusicmix_key_has_more` 分页，空列表返回 `vivomusicmix:empty` 哨兵项避免组件持续加载。
- **列表与状态同步**：新增 `ACTION_LIBRARY` 与 `BackgroundAudio.syncLibrary`，队列、当前曲、收藏和循环模式变化时去抖推送队列/收藏快照，并主动通知列表刷新。
- **点播与收藏回传**：实现 `onSetRating` 收藏、`onPlayFromMediaId` 按 mediaId 点歌、`onSkipToQueueItem` 按队列位置点歌、`onCustomAction` 循环模式切换。
- **封面与红心元数据**：写入标准化 `artUri`（仅保留 http(s)，`{size}` 替换为 `480`）和 `METADATA_KEY_RATING`（`HeartRating`），红心状态随当前曲目同步。
- **歌词透传**：`lrc_change` 改为切歌/歌词就绪时发送一次，25 秒兜底重发并按曲目、歌词、循环模式做内容去重；extras 同时携带能力位与循环模式。
- **场景诊断**：`VivoIslandNotifier.getSceneStatus` 反射优先使用官方 2 参数签名，保留 3 参数兼容回退，并记录实际命中的签名与结果。

## 验证

- `npm run build` 通过。
- Android `:app:compileDebugJavaWithJavac` 通过。
- `scripts/test-issue3-vivo-player.mjs`：6/6 通过（快照构建、mediaId 解析、大快照压缩、原生桥接及 Java 协议字段检查）。
- `test-audio-focus-contract.mjs` 通过。
- Android Release 包 `versionCode 24101` / `versionName 2.9.7`，签名证书与既有正式签名一致。

## 产物

- `CeruMusic-Mobile-v2.9.7.apk`
- 包名 `com.ceru.music.mobile`
- versionCode `24101`
- versionName `2.9.7`
- 签名证书 SHA256：`f8059b18bc542dd99f974e1c46987e9a03bcc4f2e9d6a2e989b9857c3d129c9e`

## 边界

- 本轮未在 vivo/iQOO 真机环境实际验收桌面原子随身听显示；协议字段、列表分页契约、Android 编译与 Web 构建已验证。
