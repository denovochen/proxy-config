# 代理配置维护

本仓库是 Loon、Stash 配置和分流说明的维护来源。后续调整先修改这里的模板和说明，再生成配置并导入客户端。

GitHub 仓库为私有；仓库内的模板也已脱敏。真实订阅地址、Loon MITM 证书和口令放在本机 `.local/secrets.json`，不提交到 GitHub。

## 文件与首次备份

首次备份日期：2026-10-07。

| 文件 | 用途 |
| --- | --- |
| `configs/stash.yaml` | Stash 模板，来自现用 `Default.custom.yaml` |
| `configs/loon.conf` | Loon 模板，来自现用 `塔台-Stash.conf` |
| `scripts/config.py` | 脱敏检查及本地配置生成命令，仅依赖 Python 3.9+ 标准库 |
| `secrets.example.json` | 本地敏感字段的空白样例 |
| `.local/secrets.json` | 本机真实敏感值，Git 忽略，文件权限为 600 |
| `.local/generated/` | 可导入客户端的生成文件，Git 忽略，文件权限为 600 |
| `AGENTS.md` | 后续维护时需遵循的约定 |

模板中的 `__字段名__` 是生成工具的占位符，不能直接导入客户端。请导入 `.local/generated/stash.yaml` 或 `.local/generated/loon.conf`。

原有配置文件仍可用于客户端；本次仅建立管理来源和脱敏备份。

## 当前分流约定

两份配置均包含 11 个可见策略组，策略选择如下：

| 策略组 | 选择范围 |
| --- | --- |
| `AUTO` | 对订阅节点进行自动测速选择 |
| `PROXY` | 手动选择订阅节点 |
| `人工智能`、`Claude` | 保留 `PROXY` 选项，并筛选 dm / oracle 节点 |
| `社交媒体`、`国际媒体`、`开发服务`、`加密货币` | `PROXY`、`AUTO`、`AP` |
| `Speedtest`、`漏网之鱼` | `PROXY`、`AUTO`、`AP`、`DIRECT` |
| `AP` | 筛选 ap 节点 |

- 国内 AI 走直连；Anthropic 规则集走 `Claude`，其他海外 AI 规则集走 `人工智能`。
- Speedtest / Ookla 的补充域名走 `Speedtest`。
- GitHub 等开发站点走 `开发服务`；YouTube、Spotify、Telegram 规则集走 `国际媒体`。
- 国内域名、国内 IP 和配置中的局域网规则走直连；最终未匹配流量走 `漏网之鱼`。
- Stash 使用阿里、腾讯 DoH，配置中的代理 IPv6 和 DNS IPv6 均为关闭。客户端的隧道、增强模式等界面设置需要在对应设备上单独维护。

当前配置保留的差异：

| 项目 | Stash | Loon |
| --- | --- | --- |
| Telegram 补充网段 `95.161.64.0/20` | `国际媒体` | `社交媒体` |
| 配置格式 | YAML、`proxy-providers`、`RULE-SET` | 原生分节格式、远程订阅、远程规则 |
| 插件与 MITM | 当前文件未配置 | 保留原有 63 个插件声明，以及 MITM 主机和证书设置 |

这次备份保留上述差异。若后续统一 Telegram 补充网段，需要同时修改模板和本表。Loon 与 Stash 的规则处理方式不同，跨客户端迁移不能只替换文件后缀。

## 在当前机器生成配置

首次建库已保存本机敏感值。进入仓库后执行：

```bash
python3 scripts/config.py check
python3 scripts/config.py render
```

生成文件位于 `.local/generated/`。将相应文件导入 Loon 或 Stash，然后检查订阅更新、策略组、DNS 和所修改的分流规则。

生成工具仅替换四个占位符，不下载订阅、不转换节点、不更改策略。初次生成已验证与两个现用源文件逐字节一致；本次未在客户端重新导入实测。

## 在新机器拉取与恢复

使用有权访问私有仓库的 GitHub 账号：

```bash
gh auth login
gh repo clone denovochen/proxy-config
cd proxy-config
git config user.name denovochen
git config user.email '106468359+denovochen@users.noreply.github.com'
mkdir -p .local
chmod 700 .local
cp secrets.example.json .local/secrets.json
chmod 600 .local/secrets.json
```

上述复制命令用于尚未配置敏感值的新机器，不要覆盖当前机器已有的 `.local/secrets.json`。

然后在本机填写四个字段：

- `STASH_SUBSCRIPTION_URL`：Stash 当前使用的完整订阅地址。
- `LOON_SUBSCRIPTION_URL`：Loon 当前使用的完整订阅地址。
- `LOON_CA_P12`：Loon 配置中的 `ca-p12` 值。
- `LOON_CA_PASSPHRASE`：Loon 配置中的 `ca-passphrase` 值。

两份订阅地址可能带有不同的目标格式参数，应分别保留。证书值使用配置中已有的单行编码字符串。字段必须与样例一致；缺失、空值或换行会使生成命令立即失败。

真实敏感值不随 Git 拉取同步。可从现用客户端、已有私人备份或密码管理器取回，也可以通过受信任的本地方式迁移 `.local/secrets.json`。完成后运行 `check` 和 `render`，导入生成文件。

私有仓库通过 Git / GitHub CLI 拉取。不要把 GitHub 访问令牌写入代理配置，也不要将本地生成文件另传到 Gist。

## 后续修改与更新

1. 执行 `git pull --ff-only`，读取本说明和两份模板。
2. 在 `configs/` 中修改模板，并同步更新本页的分流约定或差异说明。仅更换订阅或证书时，修改本机 `.local/secrets.json`。
3. 运行 `python3 scripts/config.py check` 和 `python3 scripts/config.py render`，检查生成结果并按修改范围进行客户端验证。
4. 检查并提交需要保存的模板、工具和文档：

```bash
git add configs README.md AGENTS.md scripts secrets.example.json .gitignore
python3 scripts/config.py check
git diff --cached --stat
git commit -m 'Update proxy configuration'
git push origin main
```

检查命令覆盖工作文件和 Git 暂存内容，确认本机已配置的敏感值没有混入提交，并检查常见私钥 / Token 格式和提交邮箱。新出现的敏感字段仍需人工识别并加入字段映射；检查结果不能保证识别所有种类的隐私。

旧的 Surge / Loon Gist 已在本次整理中删除。这个仓库作为后续维护来源，不再更新旧 Gist。
