# v2.9.5 正式版

本轮修复 issue #25、#26、#27。

## #27 歌单新歌置顶与底部遮挡

- 新加入歌单的歌曲改为插到歌单最前面（原先追加到末尾）。
- 歌单合并导入时，新导入的歌曲同样排在最前。
- 歌单详情与收藏/最近播放列表增加底部留白，最后一首歌不再被「定位当前播放 / 回到顶部」浮动按钮挡住。

## #26 汽水歌单链接导入

- 新增宿主侧汽水链接归一化：
  - 无协议链接自动补 `https://`
  - 支持分享文案中夹带的链接
  - 支持 `playlist_id` / `playlistId` / `id` / `/playlist/<id>` 提取
  - 短链 `v.douyin.com`、`qishui.com`、`qishui.douyin.com/s/...` 解析到最终 `playlist_id`
- HTTP 响应返回最终 URL（Web 与原生代理同步支持），插件拒绝原始分享链接时会自动用规范化 ID 重试。

## #25 vivo 原子岛/通知栏回归

- 根因：未授权设备的 `TRAIN=false` 仍发送高优先级 SuperX 通知，且没有媒体操作，抢占通知栏媒体卡片。
- 现在只有 `getSceneStatus(pkg, "TRAIN", 0) === true` 才发送 SuperX 原子岛卡片。
- 未授权时跳过发送并取消旧版本遗留的 `VIVO_SUPERX_TAG` 通知。
- 授权设备上的 SuperX 通知补充上一首 / 暂停/播放 / 下一首操作。
- 标准 MediaStyle 媒体通知与 MediaSession 控制保持不变。

## 验证

- `npm run build`、`gradle :app:compileDebugJavaWithJavac` 通过。
- `test-issue27-playlist-order.mjs`：新歌置顶、合并置顶、底部导航避让通过。
- `test-issue26-qishui-import.mjs`：短链与无协议链接解析为歌单 ID 导入通过。
- 原有 QA 验收、source groups、lyric timeline、format parsers、MusicFree、HTTP cancel、redirect 头剥离等回归通过。

## 产物

- `CeruMusic-Mobile-v2.9.5.apk`
- 包名 `com.ceru.music.mobile`
- versionCode `24099`
- versionName `2.9.5`
- 签名证书 SHA256：`f8059b18bc542dd99f974e1c46987e9a03bcc4f2e9d6a2e989b9857c3d129c9e`

## 边界

- 没有 vivo 真机自动化环境；#25 以 Android 编译与代码路径验证，最终通知栏/原子岛显示需真机确认。
- 汽水链接解析依赖公开跳转链路；私密歌单仍需先公开。
