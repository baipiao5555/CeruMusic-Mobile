# v2.8.7 正式版

本轮处理 GitHub Issues 中可复现、可验证的三项问题。

## #6 歌词模糊

- 播放页「播放设置与定时」新增「模糊非当前歌词」开关，默认保持旧版视觉。
- 关闭后非当前行去掉 `blur`，透明度提高到 0.76；当前行仍保持高亮，设置会持久化。

## #11 带请求头整曲下载才开播

- Android 不再先下载整首音频再转 Blob。播放取链拿到 `requestHeaders` 时，改为向本机音频代理登记短期流 ID。
- 播放器使用 `127.0.0.1` 代理地址边下边播，支持 Range；请求头不会出现在 URL 中，也不会写入播放磁盘缓存。
- 切歌、取消、加载失败会释放流登记并关闭旧连接；新跳转目标重新做网络校验，跨源不转发插件自定义头。
- 网页调试仍保留带 AbortSignal 的 Blob 路径。

## #12 v2 HTTP 客户端丢 responseType

- 随包 v2 sandbox 的 HTTP 客户端补转发 `responseType`，Worker 实际收到二进制 `Uint8Array`。
- 构建脚本对上游 sandbox 增加指纹断言；SDK 升级变化时会明确失败，提醒重新审查补丁。

## 验证

- `node scripts/test-issues-6-12.mjs`：二进制响应精确为 `255,251,144,100,0,128`，Range 头转发；歌词开关关闭后滤镜消失、透明度提高且持久化。
- `node scripts/test-musicfree-native-audio.mjs`：Android 播放地址使用本机登记流，URL 不含请求头；取消时释放迟到登记。
- `npm run build` 通过。
- 既有导入格式、Worker 音源、安装/卸载回归保持通过。

## 产物

- `CeruMusic-Mobile-v2.8.7.apk`
- 大小：7,866,272 字节
- SHA256：`f35b75935d6c245f4626f2b4d7aa804957b73dd4dc86181873c7bc2c4212c3e6`
- 包名 `com.ceru.music.mobile`，versionCode `24091`，versionName `2.8.7`
- 签名证书 SHA256：`f8059b18bc542dd99f974e1c46987e9a03bcc4f2e9d6a2e989b9857c3d129c9e`

## 边界

- #1/#7/#8 仍缺失败的原插件文件或真实歌单链接，不能仅凭现象猜测修复。
- #3/#9 需要横屏车机与 vivo 真机；#4/#10 不加入加密内容解密；#13 需要 v2.7.6 同源对照；#14 v3 单独立项。
- 本轮未在实体 Android 上复测带请求头长音频、切歌和拖进度。
