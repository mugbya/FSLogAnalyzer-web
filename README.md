# FSLogAnalyzer 落地页

FSLogAnalyzer 桌面应用的官网落地页。纯静态、无构建步骤，任何静态托管（COS 静态网站、
GitHub Pages、Nginx 等）把目录原样上传即可使用。

- `index.html`：页面结构（介绍 + 下载）
- `assets/styles.css`：样式
- `assets/app.js`：从 GitHub Releases API 拉取最新版本并渲染下载按钮
- `assets/icon.png` / `assets/icon.svg`：应用图标 / favicon

## 下载来源

不使用 COS，安装包直接分发自 GitHub Releases：

- 页面加载时请求 `https://api.github.com/repos/mugbya/FSLogAnalyzer/releases/latest`
  （公开仓库匿名可访问，支持 CORS，无需任何 token）
- 渲染版本号、发布日期、安装包列表（按平台识别 macOS Apple Silicon / Intel、
  Windows、Linux）以及更新日志
- 根据访问者操作系统高亮推荐的安装包，Hero 按钮直接指向对应安装包直链
- API 失败或限流（匿名 60 次/小时/IP，落地页场景足够）时，自动降级为
  「前往 GitHub Releases 页面下载」的引导按钮

发布新版本只需要在 GitHub 上发布新的 Release 并上传安装包，落地页无需改动。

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

需要在仓库 **Settings → Secrets and variables → Actions** 配置（与 RustyTube-web 同名）：

| Secret | 说明 |
|---|---|
| `SERVER_HOST` | 服务器地址（域名或 IP） |
| `SERVER_USER` | SSH 登录用户（需要能写 `/opt/fsloganalyzer-web`） |
| `SSH_PRIVATE_KEY` | 部署私钥（对应的公钥加到服务器 `~/.ssh/authorized_keys`） |
| `SSH_PORT` | 可选，默认 22 |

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
