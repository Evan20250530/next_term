# NextTerm

轻量级 Windows SSH 终端与服务器运维桌面软件（类似 MobaXterm 精简版），专注于高频核心运维需求与高分屏清晰体验：

- **SSH 服务器连接与跳板机 (SSH Gateway / Jump Host)**：支持密码认证、SSH 私钥文件（含 `~` 路径自动展开与 Passphrase 加密私钥）、`keyboard-interactive` 认证、**单级 / 多级跳板机中转**（复用已保存会话或独立配置，终端 + SFTP + 监控全链路走跳板隧道）、Keepalive 保活、主机指纹变更检测（TOFU）与已知主机管理、保存前**一键测试连接**（含握手耗时）、快速连接（支持直接粘贴 `user@host:port`）、**MobaXterm 配置一键导入**（支持直接扫描本机 `MobaXterm.ini` 或选择 `.mxtsessions` 文件，完整保留分组、私钥与多级跳板机）与 **`~/.ssh/config` 一键导入**。
- **Session 会话管理 & 多标签页终端**：左侧树形分组管理、搜索过滤、新建/编辑/复制/删除、JSON 导入导出、Windows DPAPI (`safeStorage`) 本地加密凭据；右侧多标签页 `xterm.js` 终端支持标签拖拽排序、**多标签同步广播输入**、**命令面板 (`Ctrl+K`)**、**8 套终端配色主题实时切换**、等宽字体/行高/光标自定义、选中即自动复制、右键快捷粘贴、终端内查找（支持区分大小写与正则 `Ctrl+Shift+F`）、`Ctrl+滚轮` 调字号、导出终端日志 (`.log`)、拖放文件直接上传与断线一键重连。
- **SFTP 文件管理 & 内置远端文本编辑器**：自动跟随当前活跃 SSH 标签挂载远端文件系统，支持**跟随终端目录 (Follow terminal folder)**、在终端中 `cd` 进入当前目录、面包屑跳转、按名称/大小/时间排序、Shift/Ctrl 多选与快捷键 (`Backspace` / `F2` / `Delete`)、**双击或点击在线编辑远端文本/配置文件 (`Ctrl+S` 直接回写)**、**可视化 `chmod` 权限修改**、新建文件夹/空文件、重命名、递归删除、批量下载与拖拽上传，内置实时传输进度队列。
- **常用 Shell 快捷命令库 (Snippets)**：内置常用 Linux 运维命令模板，支持分类管理、搜索过滤、一键在当前终端执行/填充，以及向所有已连接服务器一键广播执行。
- **底部 Tools 性能监控栏**：复用同一 SSH 连接，实时采集并展示目标 Linux 服务器的 **CPU 使用率、内存 / Swap、磁盘分区、实时上传/下载网速、SSH 往返延迟 (RTT)、系统负载、运行时长与 Top 进程**，带迷你趋势曲线（Sparkline），点击可展开多卡片详细监控面板，支持按会话开关、暂停与调整刷新频率 (`1s / 2s / 5s`)。
- **Windows 11 原生深色无边框标题栏 & 4K/HiDPI 适配**：集成原生 Windows 11 窗口控制与贴靠布局、自动记忆窗口大小与位置、支持 Electron 原生无损界面缩放 (`85% ~ 150%`，快捷键 `Ctrl+=` / `Ctrl+-` / `Ctrl+0`，自动同步标题栏高度)、Windows Per-Monitor DPI 自适应与 xterm WebGL 硬件加速高清渲染。

---

## 常用快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl+K` / `Ctrl+Shift+P` | 打开全局命令面板（搜索会话、标签、快捷命令与操作） |
| `Ctrl+,` | 打开偏好设置（主题、字体、交互与已知主机指纹） |
| `Ctrl+Shift+F` | 终端内查找（支持区分大小写与正则） |
| `Ctrl+Shift+C` / `Ctrl+Shift+V` | 终端复制 / 粘贴 |
| `Ctrl+Tab` / `Alt+1..9` | 循环切换或直达指定标签页 |
| `Ctrl+Shift+W` | 关闭当前 SSH 标签页 |
| `Ctrl+滚轮` | 实时调整终端字体大小 |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | 调整 / 重置界面无损缩放比例 |
| `F12` / `Ctrl+Shift+I` | 打开 / 关闭开发者工具 |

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

若在未开启开发者模式的 Windows 普通用户终端下打包遇到 `winCodeSign` 符号链接权限提示，可使用免提权本地打包脚本：

```bash
npm run pack:win-local
```

仅构建免安装便携版：

```bash
npm run pack:win-portable
```

产物位于 `release/` 目录：
- `NextTerm-0.1.0-x64-Setup.exe`（Windows 64 位安装程序）
- `NextTerm-0.1.0-x64-Portable.exe`（Windows 64 位单文件免安装便携版）

### 方式二：GitHub Actions 自动构建 Windows `.exe`

仓库已提供工作流模板 [docs/build-windows.yml](docs/build-windows.yml)。将其放到 `.github/workflows/build-windows.yml` 后，推送到 `main` 分支、打 `v*` 标签或在 GitHub Actions 页面手动触发 `workflow_dispatch`，即可在 `windows-latest` 上自动跑完测试并产出 Windows 64 位安装包与便携版 Artifact 下载。
