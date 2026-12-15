# FSLogAnalyzer 落地页

FSLogAnalyzer 桌面应用的官网落地页。纯静态、无构建步骤，任何静态托管（COS 静态网站、
GitHub Pages、Nginx 等）把目录原样上传即可使用。

- `index.html`：页面结构（介绍 + 下载）
- `assets/styles.css`：样式
- `assets/app.js`：并发取 GitHub API 与同源清单，渲染下载按钮
- `assets/icon.png` / `assets/icon.svg`：应用图标 / favicon
- `releases.json`：同源清单快照（由 `scripts/sync-releases.mjs` 自动生成）
- `scripts/sync-releases.mjs`：拉最新 Release 的安装包清单与更新日志，写入 `releases.json`

## 下载来源

不使用 COS，安装包直接分发自 GitHub Releases。页面**并发**请求两个来源，取版本号更高的结果：

1. `https://api.github.com/repos/mugbya/FSLogAnalyzer/releases/latest`
   （公开仓库匿名可访问、支持 CORS，带完整更新日志）
2. 同源 `releases.json`（由 `.github/workflows/sync-releases.yml` 每 10 分钟从最新 Release 重新生成）

> ⚠️ **不要只依赖浏览器直连 GitHub API。** 匿名调用限流是每 IP 每小时 60 次，公共出口 IP
> （运营商 NAT、公司网络、代理）经常早就 403。API 一失败页面立刻用同源清单，不会干等超时；
> 两个都失败才降级为「前往 GitHub Releases 页面下载」。

页面渲染版本号、发布日期、安装包列表（按平台识别 macOS Apple Silicon / Intel、Windows、
Linux）以及更新日志，并根据访问者操作系统高亮推荐安装包，Hero 按钮直接指向对应安装包直链。

发布新版本只需要在 GitHub 上发布新 Release 并上传安装包：同步 workflow 会在 10 分钟内
更新清单；想让页面立刻刷新，可以在构建仓库发完 Release 后触发 dispatch：

```bash
gh api repos/mugbya/fsLogAnalyzer-web/dispatches -f event_type=release-published
```

## 本地预览

```bash
cd fsLogAnalyzer-web
python3 -m http.server 8080
# 打开 http://127.0.0.1:8080
```

注意：直接双击打开 `index.html`（file:// 协议）时 fetch 仍可访问 GitHub API，
但建议用本地服务器预览以获得正常体验。

## 自动部署（GitHub Actions）

推送到 `main` 分支自动 rsync 同步到服务器（`.github/workflows/deploy.yml`），
也可在 Actions 页面手动触发。

`releases.json` 由 `.github/workflows/sync-releases.yml` 每 10 分钟生成、提交并同步上线
（它用同一套 SSH Secrets 自己 rsync，因为 `GITHUB_TOKEN` 推送的提交不会触发 `deploy.yml`；
两个 workflow 共用 `concurrency: deploy`，不会互相踩）。

需要在仓库 **Settings → Secrets and variables → Actions** 配置（与 RustyTube-web 同名）：

| Secret | 说明 |
|---|---|
| `SERVER_HOST` | 服务器地址（域名或 IP） |
| `SERVER_USER` | SSH 登录用户（需要能写 `/opt/fsloganalyzer-web`） |
| `SSH_PRIVATE_KEY` | 部署私钥（对应的公钥加到服务器 `~/.ssh/authorized_keys`） |
| `SSH_PORT` | 可选，默认 22 |
| `RELEASES_TOKEN` | 可选，能读 `mugbya/FSLogAnalyzer` 的 PAT（fine-grained 选 Public Repositories read-only 即可）。不配也能跑，脚本会退回 `releases.atom` + 资产探测 |

服务器侧首次准备：

```bash
sudo mkdir -p /opt/fsloganalyzer-web /etc/nginx/ssl
sudo chown $(whoami) /opt/fsloganalyzer-web
# nginx：先启用 80 块用 HTTP 跑起来，证书签好后再启用 443 块
sudo cp deploy/fsloganalyzer-web.conf /etc/nginx/conf.d/fsloganalyzer-web.conf
```

`deploy/fsloganalyzer-web.conf` 中的 HTTP(80) 块可直接对外服务，HTTPS(443) 块默认注释，
按文件头注释用 acme.sh 签发证书后启用，两种方式都支持。

## 修改仓库地址

如果仓库变更，编辑 `assets/app.js` 顶部的 `REPO` 常量，以及
`index.html` 中指向 GitHub 的几处链接。
