# v2.9.4 正式版

本轮根据 v2.9.3 QA 清单修复歌词异步竞态、切歌候选串曲、本地播放等待插件，并处理正式测试入口与生产依赖审计。

## 歌词

- 搜索歌词期间切歌：旧曲候选立即清空，迟到响应作废；候选应用前校验完整曲目身份，避免写到新曲。
- 同曲重复快速搜索只接受最近一次请求，旧结果不会回填。
- 手动选择歌词后，先前启动的插件/云端自动取词请求不能覆盖当前手选；重播仍优先使用手选。
- 「恢复自动匹配歌词」会清除手选并重新走插件/云端匹配。

## 播放

- 本地文件、下载缓存与 WebDAV 不再等待无关音源插件初始化。
- 网络插件曲目冷启动首击仍等待 provider 就绪；等待中可暂停取消。

## 测试与依赖

- 修复 `test-source-groups`、`test-lyric-timeline`、`test-format-parsers` 的测试入口/契约。
- `qs` 升级至 6.17.2；overrides 固定 `engine.io-client` 6.6.9、`ws` 8.23.2、`follow-redirects` 1.16.3、`fast-uri` 3.1.9。
- 生产依赖审计 high/critical 为 0；剩余 4 个 Cheerio 链 moderate，暂无非 breaking 修复。

## 验证

- `npm ci`、`npm run build` 通过。
- `test-lyric-timeline`、`test-format-parsers`、`test-source-groups`、`test-lyric-clock`、`test-ui-races`、`test-runtime-http-cancel`、`test-audio-focus-contract`、`test-app-update-version`、`test-built-dist-smoke`、`test-musicfree` 通过。
- QA 验收：歌词切歌隔离、自动歌词不覆盖手选、迟到搜索响应、同曲重复搜索、本地播放不等待插件、网络 provider 等待/取消、跨域 redirect 头剥离全部通过。

## 产物

- `CeruMusic-Mobile-v2.9.4.apk`
- 包名 `com.ceru.music.mobile`
- versionCode `24098`
- versionName `2.9.4`
- 签名证书 SHA256：`f8059b18bc542dd99f974e1c46987e9a03bcc4f2e9d6a2e989b9857c3d129c9e`

## 边界

- Cheerio 传递链 4 个 moderate 未消除。
- 本地/WebDAV 不等待 provider 的验收在 Chromium 同源环境完成；本轮未重新跑 Android 真机音频路径。
