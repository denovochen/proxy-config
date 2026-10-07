# 配置维护约定

- 先阅读 README.md，确认当前分流约定、客户端差异和生成流程。
- 修改代理配置时，以 configs/ 下的模板和 README.md 为维护来源；同步更新两者，不直接修改 .local/generated/ 中的生成文件。
- 保留 Loon 与 Stash 各自的原生格式。涉及路由行为的修改需检查两份模板，并明确记录客户端之间有意保留的差异。
- 真实订阅地址、证书和口令仅放在 .local/secrets.json，不得放入模板、文档、日志、Git 提交或 GitHub。
- 新增敏感字段时，同时更新 scripts/config.py 的字段映射、secrets.example.json 和 README.md。
- 修改后运行 python3 scripts/config.py check 和 python3 scripts/config.py render；按改动需要验证格式、引用和客户端行为，如实报告未验证项。
- 提交前检查暂存内容，提交邮箱使用 GitHub 的 users.noreply.github.com 地址。提交和推送仍需遵循用户的授权范围。
- 新增或补齐代码文件头注释时，作者统一使用 @author denovochen。
