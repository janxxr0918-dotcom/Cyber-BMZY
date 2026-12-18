# LuminaTeX — 流光排版 · 现代 LaTeX 创作工坊

现代沉浸式 LaTeX 创作工坊：支持中文与数学公式实时编译预览、AI 智能语法纠错与学术实时翻译、DOI/arXiv 文献一键解析、本地文件夹直连、多端协同编辑、手机遥控、流体壁纸皮肤自定义与一键导出 PDF。

## 打包为原生桌面客户端（Windows `.exe` / macOS `.dmg` / Linux `.AppImage`）并开启自动更新

本仓库已内置完整的 **Electron 桌面应用封装**（`electron/` + `electron-builder.yml`）与 **GitHub Actions 自动构建发布工作流**（`.github/workflows/release-desktop.yml`）：

1. 打开本仓库的 **Actions** 页面，选择 **Build & Release Desktop App**，点击 **Run workflow**（或推送版本标签 `git tag v1.0.0 && git push origin v1.0.0`）。
2. 等待约 5 分钟，GitHub 会自动构建 Windows 安装程序（`.exe`）、Windows 绿色便携版（`.exe`）、macOS 安装包（`.dmg`）与 Linux 客户端（`.AppImage`），并发布到仓库的 **Releases** 页面。
3. 安装后客户端内置 `electron-updater`，每次你在 GitHub 发布新版本，桌面软件启动后会自动检测、后台下载安装包并提示一键重启更新。

## 本地开发运行

```bash
npm install
cp .env.example .env   # 可选：填入 GEMINI_API_KEY 以启用 AI 翻译/纠错/公式识别
npm run dev
```
