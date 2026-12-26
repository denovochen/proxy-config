# Spotify Lyrics Plus

在 Spotify 歌词页显示原文和简体中文。默认保留 Spotify 原词和时间轴，缺词时尝试匹配外部版本，缺译时按需补译。Loon 支持在原文下方显示译文，Surge Mac 将原文和译文分成独立的上下两行。

## 在线安装

复制对应的 Raw 地址，在客户端添加远程插件或模块。每台设备只启用一份 Spotify 歌词改写插件。已有本地版时，可继续使用，也可以先停用本地版再添加远程版。

### Loon · iOS / iPadOS · 1.0.1

```text
https://raw.githubusercontent.com/denovochen/proxy-config/main/plugins/loon/SpotifyLyricsPlus.lpx
```

在支持 Script v2 的 Loon 中按 URL 添加插件。启用后打开 Spotify 的播放页，展开歌词卡片。双语模式直接显示译文，即使 Spotify 自带的翻译开关关闭也能使用。若切歌后下方卡片没刷新，先收起再展开播放页。

### Surge Mac · 1.0.2

```text
https://raw.githubusercontent.com/denovochen/proxy-config/main/plugins/surge/SpotifyLyricsPlus.sgmodule
```

在 Surge 的模块列表中按 URL 安装并启用。打开官方 Spotify 客户端，点击底栏麦克风。原文时间保持不变，时间轴允许时译文晚 1 毫秒开始，通常由 Spotify 高亮译文。Mac 分行适配使用 `OSX` 平台标识和 JSON 响应。插件会跳过 MySpotify 使用的特定无封面 `WebPlayer` 请求。

两端都需要已启用脚本与 MITM，并信任本机客户端的证书。模块只添加 `spclient.wg.spotify.com` 和 `*-spclient.spotify.com` 两类解密主机。MITM 覆盖这些主机上的 HTTPS 请求，脚本只改写匹配 `color-lyrics/v2/track` 的歌词响应。禁用插件或模块即可停用它添加的规则。无需替换主配置。

## 参数与隐私

| 参数 | 默认值 | 用途 |
| --- | --- | --- |
| `Display` | 双语 | 可改为仅译文或原文。Loon 另有原生翻译模式，依赖客户端支持。 |
| `Target` | `zh-Hans` | 也支持 `zh-Hant`、`en`、`ja` 和 `ko`。 |
| `Source` | 自动 | 网易云、LRCLIB、QQ 音乐或仅 Spotify。可指定单一来源。 |
| `PreferSpotify` | 开 | 保留原词和时间轴，按内容和顺序匹配外部译文。 |
| `FillMissing` | 开 | 收到 404 或可识别的空歌词列表时，尝试外部补词。 |
| `Google` | 开 | 将仍缺译的文本去重、分批发送给 Google 翻译。 |
| `SkipChinese` | 开 | 跳过中文歌曲，避免重复翻译。 |
| `Strict` | 开 | 核对歌名、歌手、版本和时长。 |
| `Cache` | 开 | 使用设备上的歌词与译文缓存。关闭后停止读写，已存内容仍保留。 |
| `Debug` | 关 | 只在排查时启用，记录处理阶段、来源、计数和耗时。 |

只想使用 Spotify 已有的歌词和翻译，可同时设置 `Source=仅Spotify` 和 `Google=false`。若使用外部来源，脚本可能向 Spotify 公开页面查询曲目信息，再向相关服务查询歌曲、歌词或译文。外部请求不复制 Spotify 的授权头和 Cookie。插件不处理音频。缓存保存在客户端，可能含曲目编号、译文和外部歌词，最多 48 个槽位，每个不超过 24 KiB。

客户端没有请求歌词时，插件无法主动创建歌词页。客户端也可能预载下一首，或继续显示缓存中的旧内容。验证更新时可以选择最近没打开过歌词的在线外语歌曲。未匹配、鉴权失败或翻译超时时可能仅显示原文。

## 本地安装与维护

在线地址跟随 `main` 更新。若希望固定版本，请下载同一提交下对应目录中的两个文件，保留文件名并使用本地安装方式。

- [Loon 本地版](loon/SpotifyLyricsPlus/) 使用 `SpotifyLyricsPlus.lpx` 和 `SpotifyLyricsPlus.js`。分别导入 Loon 的本地插件与脚本，确保脚本已存入当前设备。若只同步了 iCloud 文件，仍需在 Loon 检查设备上的脚本副本。
- [Surge Mac 本地版](surge/SpotifyLyricsPlus/) 使用 `SpotifyLyricsPlus.sgmodule` 和 `SpotifyLyricsPlus.js`。将两者放到当前配置所在目录，在模块列表中启用。

维护时从仓库根目录运行以下命令。第一条生成 Mac 脚本和两个远程入口，第二条只检查生成文件是否一致。测试只使用模拟数据，无需网络、客户端凭据或第三方 npm 依赖。

```sh
node plugins/build.mjs
node plugins/build.mjs --check
node --test plugins/loon/SpotifyLyricsPlus/tests/lyrics.test.cjs plugins/surge/SpotifyLyricsPlus/tests/surge.test.cjs
```
