# 代理配置与个人规则库

本仓库是 **Surge Mac**、**Mihomo（Clash Meta / Clash Verge Rev）**、**Loon iOS** 与 **Stash** 的脱敏配置模板、个人共享分流规则与技术手册的统一维护来源。

- **仓库性质**：按 **Public 公开仓库** 标准彻底脱敏维护，三端客户端可直接无鉴权拉取本仓库 `rules/` 下的个人规则文件。
- **敏感隔离**：真实订阅地址、Loon MITM 证书与口令仅存放在本机 `.local/secrets.json`（Git 忽略，权限 `600`），通过 `scripts/config.py render` 在本地 `.local/generated/` 生成可导入客户端的配置。

---

## 目录结构

| 路径 | 用途 |
| --- | --- |
| [plugins/](plugins/README.md) | Spotify Lyrics Plus 双语歌词插件、Surge Mac 模块和离线测试 |
| `rules/direct.list` | 三端共享的个人自定义直连规则（标准 classical 语法，不写策略名） |
| `rules/proxy.list` | 三端共享的个人自定义强制代理规则（标准 classical 语法，不写策略名） |
| `configs/surge-mac-native-tailscale.conf` | Surge Mac 6.13+ 模板（方式 B：原生双 Tailscale 并发 + 局域网自动切换） |
| `configs/surge-mac.conf` | Surge Mac 6.13+ 模板（方式 A：与系统级 Tailscale.app 共存） |
| `configs/mihomo.yaml` | Mihomo v1.19+（macOS / Linux）纯 `.mrs` 双栈通用模板 |
| `configs/loon.conf` | Loon iOS 3.5.4+ 轻量化原生模板（50 MB 内存红线 + 原生 Tailscale + 插件） |
| `configs/stash.yaml` | Stash 兼容备份模板 |
| `docs/rulesets-goat-guide.md` | 跨端规则源、GOAT 作者与避坑红线手册 |
| `scripts/config.py` | 脱敏检查（`check`）与本地配置渲染（`render`），仅依赖 Python 3.9+ 标准库 |
| `scripts/update_direct_rules.py` | 抓取 LIBVIO / 厂长资源防失联发布页，更新 `rules/direct.list` 自动维护区块（由 Muse 每日定时运行） |
| `secrets.example.json` | 本地敏感字段的空白样例 |
| `.local/secrets.json` | 本机真实敏感值（Git 忽略，权限 `600`） |
| `.local/generated/` | 本地渲染生成的可导入配置文件（Git 忽略，权限 `600`） |
| `AGENTS.md` | 仓库维护与安全红线约定 |

> 模板中的 `__字段名__` 是渲染占位符，不能直接导入客户端；请始终导入 `.local/generated/` 下渲染后的文件。

---

## Spotify 双语歌词

复制下方对应的 Raw 链接，在 Loon 添加远程插件或在 Surge Mac 安装远程模块。入口已引用对应的 JS，无需替换主配置。安装前请查看[安装步骤、参数和隐私说明](plugins/README.md)。

| 客户端 | 订阅入口 | 显示方式 |
| --- | --- | --- |
| Loon iOS / iPadOS | [Spotify Lyrics Plus 1.0.1](https://raw.githubusercontent.com/denovochen/proxy-config/main/plugins/loon/SpotifyLyricsPlus.lpx) | 原文下方显示译文 |
| Surge Mac | [Spotify Lyrics Plus 1.0.2](https://raw.githubusercontent.com/denovochen/proxy-config/main/plugins/surge/SpotifyLyricsPlus.sgmodule) | 原文和译文独立成行 |

需要脚本和 MITM。默认按需使用外部歌词源与 Google 补译。仅使用 Spotify 自带内容时，请设置 `Source=仅Spotify` 和 `Google=false`。

---

## 个人远程规则（三端统一引用）

公开仓库后，三端模板均自动按天拉取以下 Raw 地址：

- 直连规则：`https://raw.githubusercontent.com/denovochen/proxy-config/main/rules/direct.list`
- 强制代理：`https://raw.githubusercontent.com/denovochen/proxy-config/main/rules/proxy.list`

日常只需编辑 `rules/direct.list` 或 `rules/proxy.list` 并推送到 `main`，三端即可同步生效（或在客户端手动触发一次规则更新）。

**规则编写约束**：
- 仅写标准 classical 规则且不带策略名（如 `DOMAIN-SUFFIX,example.com`、`DOMAIN,foo.example.com`）；如需写 IP，务必追加 `,no-resolve`。
- **自动维护区块**：`rules/direct.list` 中 `AUTO-MAINTAINED` 标记内的 LIBVIO / 厂长资源域名由 Muse 每日定时抓取防失联发布页（libviogroup.github.io、cz01.vip、cz01.tv）自动更新，勿手动编辑；来源抓取失败时保留旧区块。
- **本机回环**（`localhost`、`*.localhost`、`127.0.0.0/8`、`::1/128`）与 **Tailscale 底层路由**必须保留在各端本地配置中，不放入远程规则，避免依赖外网拉取或被 AI 规则中的 `PROCESS-NAME` 抢占。

---

## 策略组与分流约定

### 统一图标与核心策略组（Surge / Mihomo / Loon）

图标全线统一使用 [homarr-labs/dashboard-icons](https://github.com/homarr-labs/dashboard-icons)（`raw.githubusercontent.com`），策略组结构与默认策略如下：

| 策略组 | 默认策略 / 类型 | 覆盖范围 |
| --- | --- | --- |
| `PROXY` | 手动选择（默认海外出口，已合并原 `漏网之鱼`） | 兜底海外流量与未命中规则的 `FINAL` |
| `人工智能` | `自建智能` / `PROXY` + `dm` / `oracle` 节点 | 海外 AI（VPSDance `global`）+ Apple Intelligence |
| `Claude` | 手动选择（`自建智能` / `AUTO` / 节点池） | Anthropic / Claude 专用规则集 |
| `社交媒体` | `自建智能`（可选 `PROXY` / `AUTO` / `AP` / 区域智能） | Twitter/X、WhatsApp、Instagram、Facebook（Mihomo/Loon 另含 Discord） |
| `国际媒体` | `日本智能`（可选 `PROXY` / `AUTO` / `AP` / 区域智能） | Sukka `stream`、YouTube、Apple TV+、Telegram |
| `开发服务` | `AUTO`（可选 `PROXY` / `AP` / 区域智能） | GitHub、Developer / `category-dev` |
| `加密货币` | `台湾智能`（可选 `PROXY` / `AUTO` / `AP` / 区域智能） | Bybit + 加密货币交易所 |
| `Speedtest` | `PROXY`（可选 `AUTO` / `AP` / `DIRECT`） | Speedtest / Ookla 测速 |
| `AP` | 手动选择（筛选 `ap` 节点） | 指定专用出口 |
| `公司内网` / `家庭内网` | 仅 Surge 方式 B：`subnet` 自动按局域网网关（`192.168.1.1` / `192.168.31.1`）在 `DIRECT` 与 `TS-Work` / `TS-Home` 间无感切换 | 对应私网段访问 |
| `自建智能` | `smart`（Surge）/ `url-test`（Mihomo/Loon）筛选 `dm` / `oracle` | 高可用自建节点自动优选 |

### 各端内核有意保留的差异

| 维度 | Surge Mac | Mihomo | Loon iOS |
| --- | --- | --- | --- |
| **大规则底座** | `Sukka non_ip` + `Loyalsoldier release/direct.txt`（`DOMAIN-SET` 自动落盘 SQLite） | `MetaCubeX` 二进制 `.mrs` + `Sukka Clash/non_ip` | `Sukka non_ip` + `MetaCubeX classical/*.list` + `Repcz Proxy.list`（控内存 ≤ 50 MB） |
| **DNS 防泄露** | 末尾 IP/LAN/SYSTEM/GEOIP 规则全线保留 `,no-resolve`，`FINAL,PROXY,dns-failed` | Fake-IP + `DustinWin/fakeip-filter.mrs` + `respect-rules: false` | 前置防泄露海外表 + 末尾 `GEOIP,CN,DIRECT`（278 KB `Country-only-cn-private.mmdb`） |
| **去广告策略** | 仅保留高频遥测 `reject-drop` + `reject-no-drop` + HTTPDNS（浏览器广告由扩展处理） | `AWAvenue-Ads-Rule-Clash.mrs`（8.5 KB）+ `Sukka reject-drop/no-drop` + `httpdns-cn.mrs` | 通过可莉 `.lpx` 插件处理，不在 `[Remote Rule]` 堆大表 |
| **Tailscale** | 方式 B 原生双 Tailnet 并发；方式 A 兼容系统级 `Tailscale.app` | 系统级 `Tailscale.app` / `tailscaled` 零脚本双端共存 | Loon 原生 `tailscale` 节点 |

---

## 本地生成与校验

### 1. 首次在新机器初始化密钥

```bash
git clone https://github.com/denovochen/proxy-config.git
cd proxy-config
git config user.name denovochen
git config user.email '106468359+denovochen@users.noreply.github.com'
mkdir -p .local && chmod 700 .local
cp secrets.example.json .local/secrets.json
chmod 600 .local/secrets.json
```

编辑 `.local/secrets.json`，填入 6 个字段（均为单行字符串）：

- `SURGE_SUBSCRIPTION_URL`：Surge 完整订阅地址
- `MIHOMO_SUBSCRIPTION_URL`：Mihomo / Clash Meta 完整订阅地址
- `LOON_SUBSCRIPTION_URL`：Loon 完整订阅地址
- `LOON_CA_P12`：Loon MITM 证书单行 Base64 字符串
- `LOON_CA_PASSPHRASE`：Loon MITM 证书口令
- `STASH_SUBSCRIPTION_URL`：Stash 完整订阅地址

### 2. 脱敏检查与本地渲染

```bash
python3 scripts/config.py check
python3 scripts/config.py render
```

渲染产物保存在 `.local/generated/`（权限 `600`）：
- `.local/generated/surge-mac-native-tailscale.conf`
- `.local/generated/surge-mac.conf`
- `.local/generated/mihomo.yaml`
- `.local/generated/loon.conf`
- `.local/generated/stash.yaml`

### 3. 离线语法校验（可选，本机已安装对应客户端时）

```bash
# Surge 语法校验
/Applications/Surge.app/Contents/Applications/surge-cli --check .local/generated/surge-mac-native-tailscale.conf
/Applications/Surge.app/Contents/Applications/surge-cli --check .local/generated/surge-mac.conf

# Mihomo 语法校验（使用临时目录，不污染正在运行的配置）
TMPM=$(mktemp -d)
"/Applications/Clash Verge.app/Contents/MacOS/verge-mihomo" -d "$TMPM" -t -f .local/generated/mihomo.yaml
rm -rf "$TMPM"
```

### 4. 导入到本机客户端常见路径（按需复制）

- **Surge Mac**：`~/Library/Application Support/Surge/Profiles/`（注意保留 Surge 本地生成的 `[MITM]` 证书字段）
- **Clash Verge Rev**：通过界面导入 `.local/generated/mihomo.yaml`，或覆盖对应 profile 文件后重载
- **Loon iOS（iCloud 同步）**：`~/Library/Mobile Documents/iCloud~com~ruikq~decar/Documents/Configs/Loon.conf`

---

## 日常变更提交检查清单

1. 修改 `configs/`、`rules/` 或 `docs/`，同步更新 `README.md`。
2. 运行 `python3 scripts/config.py check` 与 `python3 scripts/config.py render`。
3. 检查暂存文件与差异，确认无任何订阅链接、Token、证书、个人邮箱或内网隐私信息：

```bash
git status
python3 scripts/config.py check
git diff --cached --stat
```

> `scripts/config.py check` 会自动检查本机 `.local/secrets.json` 中的全部敏感值、常见私钥/Token/证书/邮箱/绝对路径格式以及 GitHub noreply 提交邮箱；但仍需在提交前人工复核新增注释与文档。
