# 跨端规则源、GOAT 作者与官方文档总手册

- **维护者**：`@author denovochen`
- **最后更新**：2026-12-21（Asia/Shanghai）
- **定位**：公共参考手册——更新或新增代理规则、模块、插件、去广告表、GeoIP 库时，先查本页确定**各端优先来源**与**格式避坑红线**。
- **上级入口**：[仓库总览 README](../README.md)

---

## 1. 三端官方文档速查

| 客户端 | 官方文档 / 手册 | 官方代码 / 示例仓 | 备注 |
| --- | --- | --- | --- |
| **Surge Mac** | [Surge 官方手册](https://manual.nssurge.com/) · [知识库 KB](https://kb.nssurge.com/) | — | 规则语法看 `rule/ruleset.html`、Smart 组看 `policy-group/smart.html`、MITM 看 `mitm/overview.html` |
| **Mihomo (Clash Meta)** | [MetaCubeX 官方 Wiki](https://wiki.metacubex.one/) | [MetaCubeX/mihomo](https://github.com/MetaCubeX/mihomo) · [Meta-Docs](https://github.com/MetaCubeX/Meta-Docs) · [Clash Verge Rev](https://github.com/clash-verge-rev/clash-verge-rev) | 配置参数与内核源码行为以 `Meta` 分支为准 |
| **Loon iOS** | [Loon 官方文档](https://nsloon.app/docs/)（[规则](https://nsloon.app/docs/Rule/) · [订阅规则](https://nsloon.app/docs/Rule/sub_rule) · [插件](https://nsloon.app/docs/Plugin/)） | [LoonExampleConfig](https://github.com/Loon0x00/LoonExampleConfig) · [LoonLiteRules](https://github.com/Loon0x00/LoonLiteRules) | 更新日志与新指令关注 `@LoonNews` |

---

## 2. 各端生态 GOAT 总览（2025–2026 实测）

**核心原则：绝不把 Surge 的规则生搬到 Mihomo / Loon，三款内核的底层格式与内存模型完全不同。**

| 维度 | **Surge Mac 6.13+** | **Mihomo v1.19+ (Mac / Linux)** | **Loon iOS 3.5.4 (50 MB 红线)** |
| --- | --- | --- | --- |
| **大规则底层存储** | `>1,000` 条 `DOMAIN-SET` 自动编译磁盘 SQLite WAL（极省内存） | 二进制 `.mrs` 极紧凑；大纯文本常驻 Go 堆（15 万行暴涨 +40 MB RSS） | iOS `NEPacketTunnelProvider` 硬限 **50 MB**，全驻留内存，严禁塞大表 |
| **支持 `DOMAIN-SET` 裸域名** | ✅ 一等原生 | ✅（`behavior: domain`, `format: text`） | ❌ **完全不支持**（会静默忽略！） |
| **支持 `.mrs` 二进制规则** | ❌ | ✅ **一等原生（首选）** | ❌ |
| **第一顺位 GOAT 底座** | [SukkaW/Surge](https://github.com/SukkaW/Surge)（`ruleset.skk.moe`） | [MetaCubeX/meta-rules-dat](https://github.com/MetaCubeX/meta-rules-dat)（官方 `.mrs`） | [Kelee / 可莉](https://hub.kelee.one)（范式与 `.lpx` 插件）+ [MetaCubeX `classical/*.list`](https://github.com/MetaCubeX/meta-rules-dat/tree/meta/geo/geosite/classical) |
| **第二顺位 GOAT 补充** | [Loyalsoldier/surge-rules](https://github.com/Loyalsoldier/surge-rules)（`release/direct.txt`） | [DustinWin/ruleset_geodata](https://github.com/DustinWin/ruleset_geodata/releases/tag/mihomo-ruleset)（`fakeip-filter.mrs` 等） | [Repcz/Tool](https://github.com/Repcz/Tool/tree/X/Loon/Rules)（`Proxy.list` / `DownloadCDN_CN.list`）+ [Loyalsoldier `release/ruleset/*.txt`](https://github.com/Loyalsoldier/surge-rules/tree/release/ruleset) |
| **去广告 / 遥测首选** | `Sukka reject-drop`/`reject-no-drop`（浏览器广告交由 uBlock Origin，避免 `domainset/reject.conf` 误杀） | [AWAvenue-Ads-Rule](https://github.com/TG-Twilight/AWAvenue-Ads-Rule)（8.5 KB 零误杀 `.mrs`）+ Sukka `reject-drop/no-drop` | 可莉 `.lpx` 插件（`BlockAdvertisers` / `Block_HTTPDNS` / `Remove_ads_by_keli`），不在 `[Remote Rule]` 堆大表 |
| **模块 / 插件 GOAT** | `DualSubs` / `BiliUniverse` / `iRingo` / `Maasea/sgmodule` | —（纯分流无 MITM 重写） | `Kelee`（[luestr/ProxyResource](https://github.com/luestr/ProxyResource)）· `VirgilClyne`（`iRingo`/`DualSubs`/`BiliUniverse`）· `fmz200` |

---

## 3. 按场景「以后去哪里找规则」优先顺序

1. **个人自定义规则（三端共享）**
   - 直接维护本仓库 [rules/direct.list](../rules/direct.list)（强制直连）与 [rules/proxy.list](../rules/proxy.list)（强制代理），使用标准 classical 语法（`DOMAIN` / `DOMAIN-SUFFIX`），三端按天自动拉取。
   - **红线**：本机回环（`localhost`、`127.0.0.0/8`、`::1/128`）与 Tailscale 底层规则必须留在各端本地模板顶部，切勿迁入远程列表。
2. **国内域名直连**
   - Surge：`Sukka non_ip/{domestic,direct}` + `Loyalsoldier/surge-rules/release/direct.txt`（`DOMAIN-SET`）
   - Mihomo：`MetaCubeX geo/geosite/cn.mrs` + `Sukka Clash/non_ip/{domestic,direct}`
   - Loon：高频 `Sukka non_ip/{domestic,direct}` + 末尾不带 `no-resolve` 的 `GEOIP,CN,DIRECT` + `278 KB` `Country-only-cn-private.mmdb`（若确需白名单域名表，**必须**用 `Loyalsoldier/surge-rules/release/ruleset/direct.txt` 而非 `release/direct.txt`）
3. **国内 IP / GeoIP 数据库**
   - Surge：`Sukka ip/china_ip.conf` + `RULE-SET,SYSTEM/LAN` + `GEOIP,CN`（末尾全部保留 `,no-resolve`，实测防国内 DoH DNS 泄露）
   - Mihomo：`MetaCubeX geo/geoip/cn.mrs`（24 KB 双栈二进制，覆盖中移铁通/政务外网/360 + 1,293 段 IPv6；比 Sukka 文本多 356.5 万活跃中国 IPv4，比 DustinWin `cnip.mrs` 少未公告保留段）
   - Loon：[Loyalsoldier/geoip](https://github.com/Loyalsoldier/geoip/tree/release) `Country-only-cn-private.mmdb`（278 KB，数学证明与 7.3 MB Full 版 0 丢中国 IP）或 [Masaiki/GeoIP2-CN](https://github.com/Masaiki/GeoIP2-CN) `Country.mmdb`（180 KB）
4. **海外防泄露护盾（拦截长尾海外站，防止查本地 DNS）**
   - Surge：`Sukka non_ip/global.conf`（配合全线 `no-resolve` 与 `FINAL,PROXY,dns-failed`）
   - Mihomo：`Sukka Clash/non_ip/global.txt` + `MetaCubeX geo/geosite/geolocation-!cn.mrs`（195 KB 二进制）
   - Loon：`Sukka non_ip/global.conf` + `Repcz/Tool/X/Loon/Rules/Proxy.list`（19,563 行标准语法，0 Apple/MS/Steam/CN 误杀）
5. **AI 分流（Claude / 海外 AI / 国内 AI / Apple Intelligence）**
   - 三端统一首选：[VPSDance/ai-proxy-rules](https://github.com/VPSDance/ai-proxy-rules)（原生拆分 `rules/{surge,clash,loon}/{anthropic,cn,global}`，日更覆盖 Cursor/Windsurf/Copilot/OpenRouter 等现代 AI；Surge 端注意把本机回环规则放在 AI 规则之前，避免 `PROCESS-NAME,codex/claude` 劫持本地网关）+ `Sukka apple_intelligence`
6. **开发 / 社媒 / 流媒体 / 加密货币专组**
   - Mihomo：`MetaCubeX/meta-rules-dat` 二进制 `.mrs`（`github`、`category-dev`、`whatsapp`、`discord`、`category-social-media-!cn`、`category-cryptocurrency`）+ `Sukka stream`/`telegram` + 手动补 `youtu.be`/`ytimg.com`
   - Loon：`MetaCubeX/meta-rules-dat` 标准语法 `classical/*.list`（同源日更、0 关键词、0 毒规则）+ `Sukka non_ip/stream` + [Bybit 补充](https://github.com/ryodtmiller/dump/blob/main/bybit.list)
   - Surge：`Sukka stream`/`telegram` + 少量稳定品牌集
7. **去广告 / 反追踪 / HTTPDNS**
   - 极简零误杀（Mihomo）：[TG-Twilight/AWAvenue-Ads-Rule](https://github.com/TG-Twilight/AWAvenue-Ads-Rule)（8.5 KB `.mrs`）+ `MetaCubeX category-httpdns-cn.mrs` + `Sukka reject-drop/no-drop`
   - 中量/强力备选（Mihomo `.mrs`）：[217heidai/adblockfilters](https://github.com/217heidai/adblockfilters)（77.5 KB Lite `.mrs`）→ `DustinWin/ads.mrs`（879 KB，上游 [anti-AD](https://github.com/privacy-protection-tools/anti-AD)）→ [hagezi/dns-blocklists](https://github.com/hagezi/dns-blocklists)（国际隐私追踪王者）
   - 浏览器端（Mac）：继续使用浏览器扩展（uBlock Origin），与代理层互补
8. **工具链与图标**
   - 订阅转换：[Sub-Store](https://github.com/sub-store-org/Sub-Store/releases) · [Script-Hub](https://github.com/Script-Hub-Org/Script-Hub)
   - 策略组图标：[homarr-labs/dashboard-icons](https://github.com/homarr-labs/dashboard-icons)（三端统一首选）· [Koolson/Qure](https://github.com/Koolson/Qure)（一律用 `raw.githubusercontent.com`）

---

## 4. 已停更 / 毒规则 / 踩坑黑名单（严禁盲用）

| 陷阱项 | 原因与实测后果 | 正确替代 |
| --- | --- | --- |
| `blackmatrix7/ios_rule_script` | **已于 `2026-10-27` 官方 Archive 永久停更**；历史大集（`Direct`/`ChinaMax`/`Apple`）含 `stripe`/`ms`/`43.0.0.0/9` 等毒规则 | Mihomo/Loon 改用 `MetaCubeX` + `Sukka` + `Repcz`；Surge 仅剩极少量稳定小集 |
| `ACL4SSR/ACL4SSR` | 历史遗产，含 `GoogleCN`/`UnBan` 导致 `recaptcha.net`/`dl.google.com`/`mtalk.google.com` 误直连 | 三端主力均已清退 |
| `Repcz/Tool` `Crypto.list` / `Direct.list` / `ChinaDomain.list` | 逐行实查确认：`Crypto.list` 含 **`myqcloud.com`/`qcloud.com`/`gcaptcha4.geetest.com`**（把腾讯云和极验拉走代理！）；`Direct.list` 含 `dl.google.com`；`ChinaDomain.list` 含 `tiktok` | 加密改用 `MetaCubeX classical/category-cryptocurrency.list`；Repcz 仅取干净的 `Proxy.list` / `DownloadCDN_CN.list` / `AppleCN.list` |
| Loon 中引用 `Loyalsoldier/surge-rules/release/*.txt` 或 `Sukka/List/domainset/*` | **Loon 不支持 Surge `DOMAIN-SET` 裸域名格式**，会被静默忽略导致大面积规则失效 | Loon 必须用 `Loyalsoldier/surge-rules/release/ruleset/*.txt` 或标准 `DOMAIN-SUFFIX` 文件 |
| Mihomo 中引用 `Sukka/Clash/ip/china_ip.txt` 或 `reject.txt` | `china_ip.txt` 仅 IPv4 且缺 **356.5 万**活跃中国 IP（中移铁通/政务外网/360）；15 万行 `reject.txt` 致 Go 堆涨 **+40 MB RSS** | 改用 `MetaCubeX geoip/cn.mrs`（24 KB 双栈）与 `AWAvenue-Ads-Rule-Clash.mrs`（8.5 KB） |
| `cdn.jsdelivr.net` 规则/图标链接 | 国内与部分出口频繁 403 / 限流 | 统一用 `raw.githubusercontent.com` |
| 已失效/迁移仓库 | 旧 GitLab `lodepuly/vpn_tool`（404）、`jwy8645`（404）、`RuCu6`（404）、`sooyaaabo/Loon`（已私密）、`Centralmatrix3/Matrix-io_script`（404） | 可莉迁至 `luestr/ProxyResource` + `hub.kelee.one`；Centralmatrix3 迁至 `Centralmatrix3/Scripts` |
