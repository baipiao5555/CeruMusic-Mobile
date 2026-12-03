# v2.8.5 正式版

修复 v2.8.2 起 Worker 沙箱被错误初始化，导致 LX / MusicFree 音源无法启用、安装卡住和卸载无反应的问题。

## 根因

- Worker 沙箱把 `globalThis.window` 直接指向 Worker 全局。运行时初始化把这种环境当成浏览器，导致 LX 和 MusicFree 的 Worker 在发送 `active` 前停住。
- 表现包括：五源合一开关不动、QQ 音乐安装一直显示「安装中…」、失败记录被当成已安装、卸载确认被市场弹层遮住。

## 修复

- `window` 改为独立的安全代理：保留 `addEventListener` 的消息桥，同时转发 `setTimeout`、`crypto`、`fetch`、`Buffer` 等属性；不再把 `window` 与 Worker 全局设为同一对象。
- LX v1.6.0 / v1.6.4、MusicFree 插件均可正常 Worker 启动；五源合一启用后注册 5 个平台。
- 安装弹层的「此 ID 已安装」改为在打开弹层时快照判断，安装过程中不再因为记录刚写入而误显示。
- 卸载确认层提高到市场弹层之上，不会再被「安装音源」覆盖。
- 随包 MusicFree 目录同步到当前 56 个插件/无版本文件链接，避免刷新前点击旧 `v1.9.26` 链接得到 404。
- MusicFree 无版本文件按平台名匹配随包能力快照，保留歌单导入和配置声明，修复 `Undeclared playlist importer: mf-import`。

## 验证

- `test-lx-enable-toggle.mjs`：实际安装 LX v1.6.0，通过界面开关启用为 5 个平台，再确认停用。
- `test-musicfree.mjs`：MusicFree Worker 搜索、播放、歌词、榜单、推荐歌单、导入全部通过。
- `test-market-install-uninstall.mjs`：实网安装 QQ 音乐 v1.9.38 成功，未出现假的「此 ID 已安装」；界面卸载确认后插件被移除。
- 既有格式解析、歌单 `ref.data`、导入格式选择测试继续通过。

## 产物

- `CeruMusic-Mobile-v2.8.5.apk`
- 大小：7,864,572 字节
- SHA256：`1f4f2871d3ed954e9114c1793a2b0a712f216353f531a5a3b242d8c47c3c3642`
- 包名 `com.ceru.music.mobile`，versionCode `24089`，versionName `2.8.5`
- 签名证书 SHA256：`f8059b18bc542dd99f974e1c46987e9a03bcc4f2e9d6a2e989b9857c3d129c9e`

## 边界

- 本轮验证来自真实 Vue 页面、Worker 沙箱和实网插件文件；未在 Android 实体手机复测。
- 第三方付费音源自身返回 500/no URL 仍属于上游服务问题。
