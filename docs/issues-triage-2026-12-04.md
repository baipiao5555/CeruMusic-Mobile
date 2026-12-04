# CeruMusic-Mobile Issue 盘点与修复（2026-12-04）

来源：GitHub `baipiao5555/CeruMusic-Mobile` Issues 和评论。GitHub API 分页读取：14 条 Issue，13 条开放、1 条关闭，不含 PR。本轮从 GitHub `main` 和正式版 `v2.8.6` 共用提交 `7a91983f720f7402152abbde845f42383007d9c0` 出发，在独立工作树修改。未改 GitHub Issue 状态，未推送或发布。

## 清单

| Issue | 状态 | 排查结论与处理方案 |
| --- | --- | --- |
| [#1](https://github.com/baipiao5555/CeruMusic-Mobile/issues/1) PC 能导入，手机音源全失败 | 待样本 | 与 #2/#7 一起排查，但不先认定同一根因。拿失败原文件/下载地址、App 版本、导入格式和错误原文，分别核对读取、识别、权限确认与启动。显式格式识别的浏览器回归通过。 |
| [#2](https://github.com/baipiao5555/CeruMusic-Mobile/issues/2) HelloWorld 洛雪源加载失败 | GitHub 已关闭 | 回复称已做兼容修复。保留关闭状态；若复发，以发帖所附脚本的具体版本做回归。本轮没有重新运行该第三方脚本。 |
| [#3](https://github.com/baipiao5555/CeruMusic-Mobile/issues/3) 横屏/车机 | 待设备验收 | 现有自适应布局与平板测试不能代替车机实测。先收机型、分辨率、DPI、Android/WebView 版本和问题页面；在常用横屏尺寸回归搜索、歌单、首页、播放/歌词、弹层、返回和触控目标，再决定是否要独立布局。 |
| [#4](https://github.com/baipiao5555/CeruMusic-Mobile/issues/4) 酷我 mflac | 与 #10 合并评估 | 先区分普通 FLAC、容器误标和受保护音质；明确提示不支持并保留低音质/可播源回退。不添加绕过内容保护的解密。 |
| [#5](https://github.com/baipiao5555/CeruMusic-Mobile/issues/5) MusicFree JSON 批量导入 | 基线已有 | 市场导入支持本地订阅 JSON 与 URL；最多 40 项，依次读取并由用户逐个确认权限，还可跳过。市场也有多选候选安装。不是静默一键授权。没有重复实现。 |
| [#6](https://github.com/baipiao5555/CeruMusic-Mobile/issues/6) 歌词模糊 | 本轮修复 | 完整歌词页 → 播放设置与定时 → 关闭「模糊非当前歌词」。去掉非当前行的滤镜、提高可读性，当前行仍高亮；默认不改变老用户视觉，可持久化。 |
| [#7](https://github.com/baipiao5555/CeruMusic-Mobile/issues/7) 本地脚本全部识别成 MusicFree / 安装失败 | 部分已有修复，待原文件 | v2.8.4 拆开格式解析，v2.8.5 恢复 Worker 并修安装/卸载。选择明确格式的回归已通过；未拿到帖主失败文件。另有旧在线 QQ 安装脚本在基线和修复版都超时，断言还固定到 v1.9.38，当前目录展示 v1.9.41；不能把它作为安装链路已通过的证据，也不能仅凭版本变化判定超时原因。 |
| [#8](https://github.com/baipiao5555/CeruMusic-Mobile/issues/8) 酷狗歌单导入失败/未知曲目 | 待两类真实样本 | 旧的公开酷狗全链接及五平台歌单替身回归通过。LX：补发生错误的公开链接/分享口令，区分短链、公开网页格式和私密歌单。Ceru v2：补社区插件及版本、导入响应样本，核对曲名、歌手、ref ID 在第三方插件返回前后是否丢失，再在负责的层修，不能把两个现象当成同一个修复。 |
| [#9](https://github.com/baipiao5555/CeruMusic-Mobile/issues/9) vivo 灵动岛 | 设备依赖 | 当前有 Android 媒体状态和 Lyricon/岛歌词兼容项，不等于 vivo 官方岛支持。先在目标 vivo/OriginOS 机型验证系统媒体卡片和上一首/暂停/下一首、进度、歌词；再确认厂商开放接口和资格，不靠模拟布局结案。 |
| [#10](https://github.com/baipiao5555/CeruMusic-Mobile/issues/10) CENC / mflac | 与 #4 合并评估 | 对标准授权内容评估平台播放器/合法解码链路；对无授权或不支持的流使用现有失败回退。此次不改解密。 |
| [#11](https://github.com/baipiao5555/CeruMusic-Mobile/issues/11) 带请求头整曲下载才开播 | 本轮修复 | Android 改为注册短期 ID 后使用本机代理，Range 边下边播；不把请求头放 URL，不写播放磁盘缓存，也不回退整曲 Base64。切歌/取消会撤销注册并关闭旧连接；新跳转目标重新做网络校验，跨源不转发插件自定义头。网页调试仍保留带 AbortSignal 的 Blob 路径。 |
| [#12](https://github.com/baipiao5555/CeruMusic-Mobile/issues/12) v2 HTTP 客户端丢 `responseType` | 本轮修复 | 检查 npm 上 0.3.16 的 SDK 与 sandbox 仍缺这个转发，不做无效升级。构建时给随包 v2 sandbox 的 HTTP 客户端补转发，实际 Worker 收到字节。自行内嵌旧 SDK 而不调用宿主客户端的第三方插件仍需作者更新。 |
| [#13](https://github.com/baipiao5555/CeruMusic-Mobile/issues/13) 想要旧版本的榜单/歌单加自装源 | 现有功能 + 待具体差异 | 当前发现页读取已选来源注册的 `charts.list` / `playlists.list`，插件没提供则不会自行补数据。先拿 v2.7.6 预期页面与具体插件做同源对照；确认是首页选源入口退化还是插件没注册，再修对应问题。v3 兼容另立项。 |
| [#14](https://github.com/baipiao5555/CeruMusic-Mobile/issues/14) 聆澜 v3 | 单独立项 | 当前只执行澜音 v2，v3 不是放开版本号即可。需要合法可测的插件包和清单，先核对 SDK/沙箱 RPC、权限、账号、子插件和桌面专用 API 的差异，再验证最小搜索、播放、榜单、歌单。 |

建议顺序：先在实体 Android 上验收 #11（带请求头的长音频、切歌、拖进度、关缓存）和 #12（同一插件请求文件头）；收齐 #1/#7/#8 的失败样本后修剩余兼容；横屏/vivo 与 v3 分开排期。

## 校验与回退

- 基线观察：#12 实际 Worker 收到字符串，修复后收到精确字节 `255,251,144,100,0,128`；JSON 不变。#6 默认非当前行在原版为 `blur(1.4px)`，浏览器测试验证关闭后滤镜消失、透明度提高且设置持久化。运行 `node scripts/test-issues-6-12.mjs`。
- #11 原版替身确认 Android 文件经 Base64 → Blob；修复版 `node scripts/test-musicfree-native-audio.mjs` 验证原生桥注册、URL 不带凭据、迟到的注册在取消时释放。JDK 测试用生产 Java 代理和本地模拟上游验证尾部未发时读到首批字节、HEAD/206/416、MIME、跨源隔离、取消关闭下游，未写盘；模拟网络许可不是 Android 系统测试。
- 现有导入格式选择、MusicFree 适配器、JSON POST 与五平台历史歌单替身检查已跑；市场在线 QQ 安装检查未通过（基线亦同）。`npm run build`、`npx cap sync android`、Gradle `assembleDebug` 成功。没有可用实体 Android/车机/vivo 设备，不声称真机通过。
- 原基线未改。补丁可从干净的 `7a91983` 使用 `git apply --check` / `git apply`；在未叠加其他改动的副本上用 `git apply -R` 回退。
