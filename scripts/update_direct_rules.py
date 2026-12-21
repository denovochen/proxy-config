#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
每日维护 rules/direct.list 中 LIBVIO 与厂长资源的自动区块。

来源（防失联发布页 / 跳转页）：
  - LIBVIO:   https://libviogroup.github.io/
  - 厂长资源: https://cz01.vip/（发布页）、https://cz01.tv/（跳转页，取重定向目标）

规则：
  - 只替换 AUTO-MAINTAINED 标记之间的内容，区块外的人工规则一律不动。
  - 某个来源抓取失败或解析结果不合理时，保留该区块旧内容不清空，
    另一个来源照常更新；进程以退出码 2 结束，让 CI 把这次运行标红。
  - 域名统一去 www. 前缀、转小写、去重、排序，写成 DOMAIN-SUFFIX。

仅依赖 Python 3.9+ 标准库。
@author denovochen
"""

import re
import sys
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TARGET = ROOT / "rules" / "direct.list"

LIBVIO_SOURCE = "https://libviogroup.github.io/"
CZ_SOURCES = ["https://cz01.vip/", "https://cz01.tv/"]

# 页面里出现但不是站点入口的域名（示例、邮箱域等）
LIBVIO_EXCLUDE = {"libvio.com"}  # 仅为官方联系邮箱 help@libvio.com 的域
CZ_EXCLUDE = {  # 示例域名与页面引用的 CDN，不是站点入口
    "baidu.com", "cdn.bytedance.com", "npm.elemecdn.com",
}

# 静态资源后缀，避免把 xxx.js / xxx.png 之类的文件名误判成域名
FILE_SUFFIXES = {
    "js", "css", "png", "jpg", "jpeg", "gif", "svg", "ico", "json",
    "woff", "woff2", "ttf", "map", "txt", "xml", "webp", "mp4",
}

DOMAIN_RE = re.compile(r"\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b")
HOST_RE = re.compile(r"^(?:[a-z0-9-]+\.)+[a-z]{2,}$")


def fetch(url):
    """抓取页面，跟随重定向，返回 (最终 URL, HTML 文本)。"""
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": (
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/126.0 Safari/537.36"
            ),
            "Accept-Language": "zh-CN,zh;q=0.9",
        },
    )
    with urllib.request.urlopen(req, timeout=25) as resp:
        final_url = resp.geturl()
        raw = resp.read(2_000_000)
    return final_url, raw.decode("utf-8", errors="ignore")


def normalize(host):
    host = host.strip().lower().rstrip(".")
    if host.startswith("www."):
        host = host[4:]
    return host


def domain_tokens(html):
    """从 HTML 原文里提取所有形似域名的 token（href 与文案都覆盖）。"""
    found = set()
    for token in DOMAIN_RE.findall(html.lower()):
        host = normalize(token)
        if host.rsplit(".", 1)[-1] in FILE_SUFFIXES:
            continue
        if HOST_RE.match(host):
            found.add(host)
    return found


class VisibleContent(HTMLParser):
    """只收集 <a href> 与可见文本，忽略 script/style 里的代码。

    厂长页的 JS 里有 this.href、window.location.href、autojump.init
    之类形似域名的代码片段，全文正则会把它们误判成域名。
    """

    def __init__(self):
        super().__init__()
        self.parts = []
        self._hidden_depth = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self._hidden_depth += 1
        elif tag == "a":
            for key, value in attrs:
                if key == "href" and value:
                    self.parts.append(value)

    def handle_endtag(self, tag):
        if tag in ("script", "style") and self._hidden_depth:
            self._hidden_depth -= 1

    def handle_data(self, data):
        if not self._hidden_depth:
            self.parts.append(data)


def visible_domain_tokens(html):
    parser = VisibleContent()
    parser.feed(html)
    return domain_tokens(" ".join(parser.parts))


def check_sane(name, domains, minimum=2, maximum=20):
    if not (minimum <= len(domains) <= maximum):
        raise ValueError(
            f"{name} 解析到 {len(domains)} 个域名，超出合理范围 "
            f"[{minimum}, {maximum}]，保留旧区块: {sorted(domains)}"
        )


def xor_decoded_texts(html):
    """解码 LIBVIO 发布页内联 JS 里 XOR 编码的字符串。

    页面入口域名全部以 xorDecode('0,31,80,...', _K) 形式存放
    （逗号分隔的十进制字符码，逐字与 key 循环 XOR），
    HTML 明文里只有注释中的个别域名，必须解码才能拿全。
    key 从页面 const _K = '...' 读取，页面换 key 时自动跟随。
    """
    key_match = re.search(r"_K\s*=\s*'([^']+)'", html)
    if not key_match:
        return []
    key = key_match.group(1)
    texts = []
    for encoded in re.findall(r"xorDecode\('([\d,]+)'", html):
        try:
            texts.append("".join(
                chr(int(n) ^ ord(key[i % len(key)]))
                for i, n in enumerate(encoded.split(","))
            ))
        except (ValueError, OverflowError):
            continue
    return texts


def collect_libvio():
    _, html = fetch(LIBVIO_SOURCE)
    # 明文（注释等）+ XOR 解码后的入口域名，取并集
    haystack = html + "\n" + "\n".join(xor_decoded_texts(html))
    domains = {
        d for d in domain_tokens(haystack)
        if ("libvio" in d or "libfabu" in d) and d not in LIBVIO_EXCLUDE
    }
    domains.add("libviogroup.github.io")  # 发布页本身
    check_sane("LIBVIO", domains)
    return sorted(domains)


def collect_cz():
    domains = {"cz01.vip", "cz01.tv"}  # 发布页与跳转页本身
    errors = []
    for url in CZ_SOURCES:
        try:
            final_url, html = fetch(url)
        except Exception as exc:  # 单个来源失败不拖垮另一个
            errors.append(f"{url}: {exc}")
            continue
        # 跳转页取重定向目标域名
        m = re.match(r"https?://([^/]+)", final_url)
        if m:
            domains.add(normalize(m.group(1)))
        domains |= visible_domain_tokens(html)
    domains -= CZ_EXCLUDE
    if len(errors) == len(CZ_SOURCES):
        raise RuntimeError("厂长资源两个来源都抓取失败: " + "; ".join(errors))
    check_sane("厂长资源", domains)
    return sorted(domains)


def render_block(name, source_note, domains):
    lines = [
        f"# >>> AUTO-MAINTAINED: {name} >>>",
        f"# 来源: {source_note}（每日自动更新，勿手动编辑本区块）",
    ]
    lines += [f"DOMAIN-SUFFIX,{d}" for d in domains]
    lines.append(f"# <<< AUTO-MAINTAINED: {name} <<<")
    return "\n".join(lines)


def replace_block(text, name, block):
    pattern = re.compile(
        rf"# >>> AUTO-MAINTAINED: {re.escape(name)} >>>.*?"
        rf"# <<< AUTO-MAINTAINED: {re.escape(name)} <<<",
        re.DOTALL,
    )
    if pattern.search(text):
        return pattern.sub(block, text, count=1)
    # 首次运行：区块不存在，追加到文件末尾
    return text.rstrip("\n") + "\n\n" + block + "\n"


def main():
    text = TARGET.read_text(encoding="utf-8")
    failures = []

    jobs = [
        ("LIBVIO", LIBVIO_SOURCE, collect_libvio),
        ("厂长资源", "https://cz01.vip/ + https://cz01.tv/", collect_cz),
    ]
    for name, source_note, collector in jobs:
        try:
            domains = collector()
        except Exception as exc:
            failures.append(f"{name}: {exc}")
            print(f"::error::{name} 更新失败，保留旧区块。{exc}")
            continue
        text = replace_block(text, name, render_block(name, source_note, domains))
        print(f"{name}: {len(domains)} 个域名 -> {', '.join(domains)}")

    if text != TARGET.read_text(encoding="utf-8"):
        TARGET.write_text(text, encoding="utf-8")
        print("rules/direct.list 已更新")
    else:
        print("rules/direct.list 无变化")

    return 2 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
