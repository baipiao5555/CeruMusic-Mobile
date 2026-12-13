# v2.9.1 正式版

本轮补齐 issue #16 的四项问题，并接入 vivo OriginOS 原子随身听协议（issue #9）。

## #16 播放与下载

- 来源插件卸载或停用后，播放会自动换到其它已启用音源；v3 曲目缺少时长、专辑时仍按精确歌名 + 歌手匹配。
- 同一平台内先尝试其它插件，再尝试失效插件的其它平台，最后才跨平台，避免失效插件拖慢回退。
- 插件管理新增「批量管理 / 全选 / 卸载 N」。
- 下载页保留多选/全选/删除所选，并新增「清空」一键清空全部记录。
- 锁屏/后台播放：原生媒体服务增加 60 秒进度停滞看门狗，通过 `stalled` 事件让 JS 在媒体时钟确实停住时换源。

## #9 vivo 原子随身听

- `MediaPlaybackService` 改为 `MediaBrowserService`，导出并声明 `android.media.browse.MediaBrowserService` 与 `com.vivo.musicwidgetmix.support.service`。
- `MediaMetadata` 写入 `vivomusicmix.media.metadata.support_event`：播放控制、歌曲信息、封面、歌词、seek、锁屏。
- 歌词通过 `MediaSession.setExtras()` 发送：`vivomusicmix.meida.extra.key.action`、`vivomusicmix.extra.key.lyric`（两位百分秒 LRC）、`vivomusicmix.extra.key.meidia_id`，每 10 秒重发一次。
- 顶部原子岛歌词是否显示仍取决于 vivo 包名白名单；控制中心/桌面原子随身听/锁屏卡片走协作服务协议。

## 验证

- `npm run build` 通过。
- `test-source-fallback-order.mjs`、`test-midstream-fallback.mjs`、`test-v3-source-fallback.mjs` 通过。
- `test-plugin-batch-uninstall.mjs`、`test-downloads-clear-all.mjs` 通过。
- `gradle :app:compileDebugJavaWithJavac` 通过。
- APK 内已确认包含 vivo action、`vivomusicmix` 歌词 key 与 v3 换源代码。

## 产物

- `CeruMusic-Mobile-v2.9.1.apk`
- 包名 `com.ceru.music.mobile`
- versionCode `24095`
- versionName `2.9.1`
- 签名证书 SHA256：`f8059b18bc542dd99f974e1c46987e9a03bcc4f2e9d6a2e989b9857c3d129c9e`

## 边界

- 没有 vivo/iQOO 真机，原子随身听/顶部原子岛未做真机验收；顶部原子岛歌词需要 vivo 白名单。
- 锁屏/后台换源的原生看门狗未在实体 Android 锁屏场景复测。
