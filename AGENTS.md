# 配置维护约定

- 先阅读 `README.md` 与 `docs/rulesets-goat-guide.md`，确认当前分流约定、客户端差异和生成流程。
- 修改代理配置时，以 `configs/` 下的模板、`rules/` 下的共享规则与 `README.md` 为维护来源；同步更新文档，不直接修改 `.local/generated/` 中的生成文件。
- 保留 Surge、Mihomo、Loon、Stash 各自的原生格式与内核特性（例如 Surge `DOMAIN-SET` + 末尾 `no-resolve`、Mihomo 二进制 `.mrs`、Loon 50 MB 内存红线与 `classical` 语法）。涉及跨端路由变更时，同步检查对应模板并记录有意保留的差异。
- 新增个人日常直连/代理域名优先写入 `rules/direct.list` 或 `rules/proxy.list`（标准 classical 语法，不带策略名）；本机回环（`localhost` / `127.0.0.0/8` / `::1/128`）与 Tailscale 底层规则保留在各端本地模板中，不得迁入远程规则。
- 本仓库按 **Public** 标准脱敏维护：真实订阅地址、Sub-Store 域名/Token、CA 证书和口令仅放在本机 `.local/secrets.json`（权限 `600`，Git 忽略），严禁进入模板、规则、文档、日志、Git 提交或 GitHub；同时避免在仓库中写入个人邮箱、公司账号/主机名、本机绝对路径（用 `~/` 代替）及真实公网 IP。
- 新增敏感字段时，同步更新 `scripts/config.py` 的 `PROFILES` 映射、`secrets.example.json` 和 `README.md`。
- 修改后必须运行 `python3 scripts/config.py check` 和 `python3 scripts/config.py render`；修改 Surge / Mihomo 模板时按需用 `surge-cli --check`、`verge-mihomo -t` 做语法验证，如实报告结果与未验证项。
- 提交前检查暂存内容，提交邮箱使用 GitHub 的 `users.noreply.github.com` 地址。提交和推送仍需遵循用户的授权范围。
- 新增或补齐代码文件头注释时，作者统一使用 `@author denovochen`。
