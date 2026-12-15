#!/usr/bin/env node
/* ==========================================================================
   releases.json 快照生成脚本（零依赖，Node 18+）

   用法：
     node scripts/sync-releases.mjs                    # 写入 releases.json
     RELEASES_TOKEN=ghp_xxx node scripts/sync-releases.mjs

   取数顺序：
     1. GitHub Releases API（配置 RELEASES_TOKEN 时不吃 60 次/小时的匿名配额，
        且会跳过 prerelease，能拿到 Release 正文用于更新日志）
     2. releases.atom + 资产 HEAD 探测（不走 API、不占配额；拿不到正文）

   为什么需要这个脚本：浏览器直连 api.github.com 是匿名调用，限流按出口 IP
   计算，公共 IP 很容易 403。一旦 403，页面只能回退到这份同源快照；定时跑
   本脚本就能让快照跟着最新 Release 走。
   ========================================================================== */

import { writeFileSync } from 'node:fs';

const REPO = process.env.RELEASES_REPO || 'mugbya/FSLogAnalyzer';
const OUT = process.env.RELEASES_OUT || 'releases.json';
const TOKEN = process.env.RELEASES_TOKEN || '';

/* 只收安装包；*.sig、latest.json、自动更新包（*.app.tar.gz）页面用不上 */
const ASSET_EXT = /\.(dmg|pkg|exe|msi|appimage|deb|rpm|zip|tar\.gz|tar\.xz|7z)$/i;
const ASSET_SKIP = /(\.sig|latest\.json|\.app\.tar\.gz)$/i;

/* releases.atom 兜底时按这些命名探测资产是否存在（与打包配置保持一致） */
const ASSET_PATTERNS = [
  (v) => `FSLogAnalyzer_${v}_aarch64.dmg`,
  (v) => `FSLogAnalyzer_${v}_x64.dmg`,
  (v) => `FSLogAnalyzer_${v}_x64-setup.exe`,
  (v) => `FSLogAnalyzer_${v}_x64_en-US.msi`,
  (v) => `FSLogAnalyzer_${v}_amd64.AppImage`,
  (v) => `FSLogAnalyzer_${v}_amd64.deb`,
  (v) => `FSLogAnalyzer_${v}_x86_64.rpm`
];

const isAsset = (name) => ASSET_EXT.test(name) && !ASSET_SKIP.test(name);
const dateOnly = (value) => {
  const ts = Date.parse(value || '');
  return Number.isNaN(ts) ? '' : new Date(ts).toISOString().slice(0, 10);
};

async function getJson(url) {
  const headers = { accept: 'application/vnd.github+json' };
  if (TOKEN) headers.authorization = `Bearer ${TOKEN}`;
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`GitHub API HTTP ${response.status}（${url}）`);
  return response.json();
}

async function viaApi() {
  const release = await getJson(`https://api.github.com/repos/${REPO}/releases/latest`);
  const tag = String(release.tag_name || release.name || '').trim();
  if (!tag) throw new Error('Release 缺少 tag_name');

  const files = (release.assets || [])
    .filter((asset) => isAsset(asset.name))
    .map((asset) => ({
      name: asset.name,
      url: asset.browser_download_url,
      size: asset.size,
      date: dateOnly(asset.updated_at || asset.created_at || release.published_at)
    }));

  if (!files.length) throw new Error('最新 Release 里没有识别出的安装包');
  return {
    tag,
    releaseDate: dateOnly(release.published_at || ''),
    notes: String(release.body || ''),
    files
  };
}

async function viaAtom() {
  const response = await fetch(`https://github.com/${REPO}/releases.atom`);
  if (!response.ok) throw new Error(`releases.atom HTTP ${response.status}`);
  const feed = await response.text();

  const entries = [];
  const entryRe = /<entry>([\s\S]*?)<\/entry>/g;
  let match;
  while ((match = entryRe.exec(feed))) {
    const body = match[1];
    const tag = (/releases\/tag\/([^"]+)"/.exec(body) || [])[1];
    const updated = (/<updated>([^<]+)<\/updated>/.exec(body) || [])[1] || '';
    if (tag) entries.push({ tag, updated });
  }
  if (!entries.length) throw new Error('releases.atom 里没有 Release 条目');

  /* atom 条目顺序不可靠，按 updated 取最新 */
  entries.sort((a, b) => (Date.parse(b.updated) || 0) - (Date.parse(a.updated) || 0));
  const latest = entries[0];
  const version = latest.tag.replace(/^v/i, '');

  const files = [];
  for (const pattern of ASSET_PATTERNS) {
    const name = pattern(version);
    const url = `https://github.com/${REPO}/releases/download/${latest.tag}/${name}`;
    try {
      const head = await fetch(url, { method: 'HEAD', redirect: 'follow' });
      if (!head.ok) continue;
      files.push({
        name,
        url,
        size: Number(head.headers.get('content-length')) || 0,
        date: dateOnly(head.headers.get('last-modified') || latest.updated)
      });
    } catch (error) {
      /* 单个资产探测失败不影响其它资产 */
    }
  }

  if (!files.length) throw new Error('releases.atom 对应版本没有探测到安装包');
  return {
    tag: latest.tag,
    releaseDate: dateOnly(latest.updated),
    notes: '',
    files
  };
}

async function main() {
  const attempts = TOKEN
    ? [['api(鉴权)', viaApi], ['atom', viaAtom]]
    : [['api(匿名)', viaApi], ['atom', viaAtom]];

  let result = null;
  for (const [label, fn] of attempts) {
    try {
      result = await fn();
      console.log(`✅ 数据来源：${label} · ${result.tag} · ${result.files.length} 个安装包`);
      break;
    } catch (error) {
      console.warn(`⚠️  ${label} 失败：${error.message}`);
    }
  }

  if (!result) {
    console.error('❌ 所有数据源都失败，保留现有 releases.json');
    process.exit(1);
  }

  const payload = {
    tag: result.tag,
    releaseDate: result.releaseDate,
    notes: result.notes,
    files: result.files
  };
  writeFileSync(OUT, JSON.stringify(payload, null, 2) + '\n');
  console.log(`📝 已写入 ${OUT}`);
}

await main();
