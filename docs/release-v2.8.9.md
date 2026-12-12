# v2.8.9 正式版

本轮更新音源市场，接入社区澜音 v3 目录。

## 音源市场

- 新增独立的「澜音 v3」分类，与「澜音 / LX」「MusicFree」「全部格式」分开。
- 接入 `ceru-list-v3.json` 目录，随包内置 55 个 v3 音源条目，启动后可按分类浏览和搜索。
- v3 卡片显示「澜音 v3」标识、作者、版本和说明；获取后仍走 v3 独立解析、安装确认和权限核对。
- 刷新目录继续走 GitHub 原始文件 / GitHub Pages 双线路，CDN 需手动选择；v3 目录与 v2、LX、MusicFree 缓存分开保存。
- v3 插件安装后使用独立 `V3PluginHost` 运行，v2 与 LX 的原路径不变。

## 兼容范围

- v3 音源插件支持 `provides.providers` 的搜索、取链、歌词、网络权限、配置与存储。
- v3 自定义页面、账号登录、Guest、Socket、歌单导入器暂未接入手机版，会在对应入口明确提示。

## 验证

- `npm run build` 通过。
- v3 市场分类、55 个条目、分类筛选、卡片标识验证通过。
- 通过市场下载真实 `ceru.172mix@1.1.2` v3 插件，安装确认页显示「澜音 v3」和网络权限，安装后 `running=true`。
- v3 目录与 v2/LX/MusicFree 目录解析、缓存、下载路径相互独立。

## 产物

- `CeruMusic-Mobile-v2.8.9.apk`
- 包名 `com.ceru.music.mobile`
- versionCode `24093`
- versionName `2.8.9`
- 签名证书 SHA256：`f8059b18bc542dd99f974e1c46987e9a03bcc4f2e9d6a2e989b9857c3d129c9e`

## 边界

- 本轮完成浏览器/构建和 v3 市场安装链路验证；正式包仍需 Android 安装启动复验。
- v3 的高级页面/账号/Guest 能力不在本轮范围。
