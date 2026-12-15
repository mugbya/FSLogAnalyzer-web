/**
 * FSLogAnalyzer 下载页数据加载
 *
 * 数据来源（并发请求、取版本号更高的结果）：
 * - GitHub Releases API（匿名、支持 CORS，带完整更新日志）
 * - 同源 `releases.json` 快照（由 scripts/sync-releases.mjs 定时从最新 Release 生成）
 *
 * API 常因匿名限流（60 次/小时按出口 IP）返回 403——公共 IP 很容易被刷爆，
 * 此时立刻用同源清单，不等超时；两边都失败才降级为「前往 GitHub Releases」。
 */
(function () {
  "use strict";

  const REPO = "mugbya/FSLogAnalyzer";
  const API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
  const MANIFEST_URL = "releases.json";
  const RELEASES_URL = `https://github.com/${REPO}/releases`;
  const LATEST_URL = `${RELEASES_URL}/latest`;

  // ── 平台识别 ────────────────────────────────
  function detectOS() {
    const ua = navigator.userAgent;
    if (/Mac/i.test(ua)) return "mac";
    if (/Windows/i.test(ua)) return "windows";
    if (/Linux/i.test(ua) && !/Android/i.test(ua)) return "linux";
    return "unknown";
  }

  // 根据文件名识别安装包对应的平台
  function classifyAsset(name) {
    const lower = name.toLowerCase();
    if (lower.endsWith(".dmg")) {
      return lower.includes("aarch64") || lower.includes("arm64")
        ? { os: "mac", arch: "Apple Silicon", icon: "🍎" }
        : { os: "mac", arch: "Intel", icon: "🍎" };
    }
    if (lower.endsWith(".exe") || lower.endsWith(".msi")) {
      return { os: "windows", arch: "x64", icon: "🪟" };
    }
    if (lower.endsWith(".appimage") || lower.endsWith(".deb") || lower.endsWith(".rpm")) {
      return { os: "linux", arch: lower.includes("arm") ? "ARM" : "x64", icon: "🐧" };
    }
    return null; // 校验和、源码包等不展示
  }

  function formatSize(bytes) {
    if (!bytes) return "";
    const mb = bytes / 1024 / 1024;
    return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
  }

  function formatDate(iso) {
    if (!iso) return "";
    return iso.slice(0, 10).replace(/-/g, "/");
  }

  // ── 更新日志（极简 markdown 渲染）──────────
  function renderNotes(md) {
    const el = document.createElement("div");
    if (!md) {
      el.textContent = "暂无更新说明。";
      return el;
    }
    let html = "";
    let inList = false;
    for (const rawLine of md.split(/\r?\n/)) {
      const line = rawLine.trim();
      const esc = (s) =>
        s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const inline = (s) =>
        esc(s)
          .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
          .replace(/`([^`]+)`/g, "<code>$1</code>");
      if (line.startsWith("#")) {
        if (inList) { html += "</ul>"; inList = false; }
        html += `<h3>${inline(line.replace(/^#+\s*/, ""))}</h3>`;
      } else if (line.startsWith("- ") || line.startsWith("* ")) {
        if (!inList) { html += "<ul>"; inList = true; }
        html += `<li>${inline(line.slice(2))}</li>`;
      } else if (line === "") {
        if (inList) { html += "</ul>"; inList = false; }
      } else {
        if (inList) { html += "</ul>"; inList = false; }
        html += `<p>${inline(line)}</p>`;
      }
    }
    if (inList) html += "</ul>";
    el.innerHTML = html;
    return el;
  }

  // ── 渲染 ────────────────────────────────────
  function show(id) {
    document.getElementById(id).classList.remove("hidden");
  }

  function renderRelease(release) {
    document.getElementById("download-loading").classList.add("hidden");
    document.getElementById("download-error").classList.add("hidden");

    const assets = (release.assets || [])
      .map((a) => ({ ...a, platform: classifyAsset(a.name) }))
      .filter((a) => a.platform && a.state === "uploaded");

    // 版本号 / 日期
    document.getElementById("release-tag").textContent =
      release.tag_name || release.name || "";
    document.getElementById("release-date").textContent =
      `发布于 ${formatDate(release.published_at)}`;
    document.getElementById("hero-version").textContent =
      `最新版本 ${release.tag_name || ""} · 发布于 ${formatDate(release.published_at)}`;

    // 当前平台优先排序，其余保持 GitHub 顺序
    const current = detectOS();
    const ordered = [...assets].sort(
      (a, b) => (b.platform.os === current) - (a.platform.os === current)
    );

    const list = document.getElementById("asset-list");
    list.innerHTML = "";
    ordered.forEach((a, i) => {
      const isRecommended = current !== "unknown" && a.platform.os === current && i === 0;
      const item = document.createElement("div");
      item.className = "asset" + (isRecommended ? " recommended" : "");
      item.innerHTML = `
        <span class="asset-platform">${a.platform.icon}</span>
        <div class="asset-info">
          <div class="asset-name">${a.platform.os === "mac" ? `macOS (${a.platform.arch})` : `${{ windows: "Windows", linux: "Linux" }[a.platform.os]} (${a.platform.arch})`}</div>
          <div class="asset-meta">${a.name} · ${formatSize(a.size)} · ${formatDate(a.updated_at)}</div>
        </div>
        ${isRecommended ? '<span class="asset-badge">推荐</span>' : ""}
        <a class="btn btn-primary" href="${a.browser_download_url}" rel="noopener">下载</a>
      `;
      list.appendChild(item);
    });

    // Hero 按钮指向推荐安装包
    if (ordered.length && current !== "unknown") {
      const recommended = ordered.find((a) => a.platform.os === current);
      if (recommended) {
        const btn = document.getElementById("hero-download");
        btn.href = recommended.browser_download_url;
        btn.textContent = `下载 ${release.tag_name} (${{
          mac: "macOS",
          windows: "Windows",
          linux: "Linux",
        }[current]})`;
      }
    }

    // macOS 未公证安装提示（仅当有 macOS 安装包时显示）
    const hasMac = assets.some((a) => a.platform.os === "mac");
    document.getElementById("mac-note").classList.toggle("hidden", !hasMac);

    // 更新日志
    const notesWrap = document.getElementById("release-notes");
    notesWrap.replaceChildren(renderNotes(release.body));

    show("download-content");
  }

  function renderError() {
    document.getElementById("download-loading").classList.add("hidden");
    show("download-error");
    const btn = document.getElementById("hero-download");
    btn.href = LATEST_URL;
    btn.textContent = "前往 GitHub 下载最新版本";
    document.getElementById("hero-version").textContent =
      "版本信息加载失败，可点击上方按钮直接前往 Releases 页面";
  }

  // 复制 macOS 修复命令
  function wireCopyButton() {
    const btn = document.getElementById("mac-note-copy");
    btn.addEventListener("click", async () => {
      const text = document.getElementById("mac-note-command").textContent;
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = "已复制 ✓";
      } catch (e) {
        // 非安全上下文降级：选中文本让用户手动 Cmd+C
        const range = document.createRange();
        range.selectNodeContents(document.getElementById("mac-note-command"));
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        btn.textContent = "已选中，请按 ⌘C";
      }
      setTimeout(() => (btn.textContent = "复制"), 2000);
    });
  }

  // ── 数据来源 ────────────────────────────────
  // 版本号逐段数字比较：v1.0.4 vs 1.0.10 → 后者更新
  function versionKey(tag) {
    return String(tag || "").match(/\d+/g)?.map(Number) || [];
  }

  function isNewer(candidate, current) {
    const a = versionKey(candidate && candidate.tag_name);
    const b = versionKey(current && current.tag_name);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const diff = (a[i] || 0) - (b[i] || 0);
      if (diff) return diff > 0;
    }
    return false;
  }

  // 把同源清单转成与 GitHub API 返回同构的 release 对象
  function manifestToRelease(data) {
    if (!data || !Array.isArray(data.files) || !data.files.length) return null;
    return {
      tag_name: data.tag || data.version || "",
      published_at: data.releaseDate || "",
      body: data.notes || "",
      assets: data.files.map((f) => ({
        name: f.name,
        size: f.size,
        updated_at: f.date,
        browser_download_url: f.url,
        state: "uploaded",
      })),
    };
  }

  async function fetchFromApi() {
    const res = await fetch(API_URL, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const release = await res.json();
    if (release.draft || (release.assets || []).length === 0) {
      throw new Error("no published assets");
    }
    return release;
  }

  async function fetchFromManifest() {
    const res = await fetch(MANIFEST_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const release = manifestToRelease(await res.json());
    if (!release) throw new Error("manifest is empty");
    return release;
  }

  async function loadRelease() {
    // 并发请求：API 一 403 立刻用清单，不会先干等超时
    const [api, manifest] = await Promise.allSettled([
      fetchFromApi(),
      fetchFromManifest(),
    ]);
    const ok = [];
    if (api.status === "fulfilled") ok.push(api.value);
    else console.warn("[FSLogAnalyzer] GitHub API 不可用，改用同源清单：", api.reason);
    if (manifest.status === "fulfilled") ok.push(manifest.value);
    else console.warn("[FSLogAnalyzer] 同源清单不可用：", manifest.reason);
    if (!ok.length) throw new Error("all release sources failed");
    // API 排在前面：版本相同时保留它的更新日志
    return ok.reduce((best, cur) => (isNewer(cur, best) ? cur : best));
  }

  // ── 主流程 ──────────────────────────────────
  async function init() {
    wireCopyButton();
    try {
      renderRelease(await loadRelease());
    } catch (err) {
      console.warn("[FSLogAnalyzer] 加载 release 信息失败：", err);
      renderError();
    }
  }

  // 供控制台调试 / 测试：window.FSLOG_TEST.renderRelease(fakeRelease)
  window.FSLOG_TEST = { renderRelease };

  init();
})();
