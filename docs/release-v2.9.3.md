# v2.9.3 正式版

本轮修复歌词重搜选择（issue #21）和冷启动后第一次播放失败。

## #21 歌词重新搜索并选择版本

- 全屏歌词页右上角新增「搜索并选择歌词」。
- 弹层可编辑歌名/歌手，搜索 LrcLib、QQ音乐、网易云的同步歌词候选。
- 候选显示来源、匹配度、行数和前两句预览；点击「使用」立即切换。
- 选择按 `插件/平台/曲目/歌名/歌手` 记住到本机，重开 App 或换歌回来仍优先使用。
- 提供「恢复自动匹配歌词」，清除手动选择并重新走插件/云端链路。
- 修复弹层透明度、层级、输入框留白和底部遮挡。

## 冷启动第一次播放失败

- 根因：冷启动先恢复播放队列，插件还在异步加载；此时点播放会直接报「音源插件未启用」，再点一次才成功。
- `startPlayback` 在音源解析前等待匹配 provider 就绪（最多 12 秒），取消/切歌仍会中断等待。
- 插件全部加载完成且确实没有匹配来源时，约 700ms 后快速失败，不长时间卡住。

## 验证

- `npm run build` 通过。
- `test-lyric-search-select.mjs`：插件歌词 → 搜索 → 选择「版本B」→ 刷新后仍为「版本B」。
- `test-cold-start-play.mjs`：插件加载中第一下播放等待并成功，不再报「音源插件未启用」。
- `test-source-fallback-order.mjs`、`test-midstream-fallback.mjs`、`test-v3-source-fallback.mjs`、`test-downloads-clear-all.mjs` 全部通过。

## 产物

- `CeruMusic-Mobile-v2.9.3.apk`
- 包名 `com.ceru.music.mobile`
- versionCode `24097`
- versionName `2.9.3`
- 签名证书 SHA256：`f8059b18bc542dd99f974e1c46987e9a03bcc4f2e9d6a2e989b9857c3d129c9e`

## 边界

- 歌词候选来自公开云端歌词库，不保证每首歌都有；没有结果时可改歌名/歌手再搜。
- 冷启动等待上限 12 秒；插件自身加载超过 12 秒仍会按失败处理。
