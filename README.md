# NextTerm

轻量级 Windows SSH 终端与服务器运维桌面软件（类似 MobaXterm 精简版），专注于高频核心需求：

- **SSH 服务器连接与跳板机 (SSH Gateway / Jump Host)**：支持密码认证、SSH 私钥文件（含 Passphrase 加密私钥）、`keyboard-interactive` 认证、**单级 / 多级跳板机中转**（支持直接复用已保存会话作为跳板机，或独立配置跳板机密码/私钥，终端 + SFTP + 监控全链路走跳板隧道）、Keepalive 保活、主机指纹变更检测（TOFU）、一键快速连接（支持直接粘贴 `user@host:port`）。
- **Session 会话管理 & 多标签页**：左侧树形分组管理、搜索过滤、新建/编辑/复制/删除会话、JSON 导入导出、本地加密保存密码（Windows 自动使用 DPAPI `safeStorage`）；右侧多标签页终端（`xterm.js`），支持标签拖拽排序、选中即自动复制、右键快捷粘贴、终端内查找 (`Ctrl+Shift+F`)、字体缩放、拖放文件到终端直接上传、断线一键重连。
- **SFTP 文件上传与下载**：自动跟随当前活跃的 SSH 标签挂载远端文件系统，支持**跟随终端目录 (Follow terminal folder)**、面包屑点击路径跳转、按名称/大小/时间排序、新建文件夹/空文件、重命名、递归删除、单文件/多选/整文件夹下载、按钮上传及直接拖拽上传，内置实时传输进度队列（含速率、进度条、取消与下载完成后一键打开文件夹）。
- **底部 Tools 性能监控栏**：复用同一 SSH 连接，实时采集并展示目标 Linux 服务器的 **CPU 使用率、内存 / Swap、磁盘分区、实时上传/下载网速、系统负载与运行时长**，带迷你趋势曲线（Sparkline），点击可展开 4 卡片详细监控面板，支持暂停与调整刷新频率 (`1s / 2s / 5s`)。

- **高清晰 UI & 4K/HiDPI 适配**：支持 Electron 原生无损界面缩放 (`90% ~ 150%`，快捷键 `Ctrl+=` / `Ctrl+-` / `Ctrl+0`)、Windows Per-Monitor DPI 自适应、xterm WebGL 硬件加速高清渲染（无 GPU 时自动平滑降级）与 512px / 7 尺寸高清图标。

---

## 本地开发运行

要求 Node.js >= 20：

```bash
npm install
npm run dev
```

或生产构建并启动：

```bash
npm run build
npm start
```

## 运行测试

```bash
npm run typecheck
npm test
```

## 打包 Windows 64 位安装包与便携版 (.exe)

### 方式一：本地打包（Windows 或已安装 Wine 的 Linux）

```bash
npm install
npm run pack:win
```

产物位于 `release/` 目录：
- `NextTerm-0.1.0-x64-Setup.exe`（Windows 64 位安装程序）
- `NextTerm-0.1.0-x64-Portable.exe`（Windows 64 位单文件免安装便携版）

### 方式二：GitHub Actions 自动构建 Windows `.exe`

仓库已提供工作流模板 [docs/build-windows.yml](docs/build-windows.yml)。将其放到 `.github/workflows/build-windows.yml` 后，推送到 `main` 分支、打 `v*` 标签或在 GitHub Actions 页面手动触发 `workflow_dispatch`，即可在 `windows-latest` 上自动跑完测试并产出 Windows 64 位安装包与便携版 Artifact 下载。
