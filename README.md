# 烧饼论坛 VS Code 插件 & 终端 TUI (`sbbbs-vscode`)

在 VS Code 中通过**官方 JSON API（`/api/v1/`）+ 虚拟 Markdown 文档 + 原生 Comment API + Vim 风格终端 TUI** 浏览、发贴和回复[烧饼论坛（sb.sb）](https://sb.sb/)。

- **原生阅读体验**：点击贴子直接以只读虚拟 `.md` 文档打开，可搭配 VS Code 自带 Markdown Preview 双栏阅读；图片默认折叠为链接，支持在 VS Code 内置图片查看器直接打开。
- **原生 Comment API 回复**：点击主贴或任意楼层（含楼中楼）行号旁的 `+` 即可原位弹出回复框，回复楼层自动附带 `@用户名 #楼层号 `；回复主贴采用一致的内联交互。
- **通知提醒**：侧边栏实时展示未读通知与红点角标（不含私信），点击通知直达对应贴子和楼层并自动消除未读点，全部读完自动同步服务端已读状态。
- **Vim 风格终端 TUI**：零运行时依赖，复用同一份 OIDC 会话，一键在 VS Code 集成终端运行，也可在任意系统终端独立启动。
- **标准 OIDC + PKCE（`S256`）认证**：内置默认公开客户端 `client_id`（无 `client_secret`），未登录亦可访客浏览公开版块，登录后自动管理轮换 Refresh Token 并防并发重放。

---

## 一、安装方式

### 方式 1：直接下载预编译产物安装（推荐）

从 [GitHub Releases](https://github.com/zmailday/sbbbs-vscode/releases) 或本仓库 [release/](./release) 目录下载对应文件：

- **VS Code 插件（`.vsix`）**：
  - 图形界面：在 VS Code 左侧打开「扩展 (`Ctrl+Shift+X`)」→ 点击右上角 `...` → **「从 VSIX 安装…」** → 选择 `sbbbs-vscode-0.1.0.vsix`。
  - 命令行安装：
    ```bash
    code --install-extension release/sbbbs-vscode-0.1.0.vsix
    ```
- **独立终端 TUI（可选）**：
  - 安装插件后可直接从插件侧边栏一键打开，无需额外配置；
  - 若想在系统终端（Windows Terminal / PowerShell / bash / zsh）脱离 VS Code 独立运行，仅需 Node.js >= 20：
    ```bash
    node release/sbbbs-tui.js
    ```

### 方式 2：从源码自行编译安装

见下方 [五、从源码编译与打包](#五从源码编译与打包)。

---

## 二、使用指南

### 1. 访客浏览与 OIDC 登录

安装完成后，点击 VS Code 左侧活动栏的 **「烧饼论坛」** 图标即可进入：

- 未登录时自动进入**访客模式**，可直接浏览全站公开贴子列表和详情。
- 点击「通知提醒」中的 **「点击执行 OIDC 登录以查看通知」**、点击左下角/右下角状态栏 **`烧饼 (访客)`**，或执行命令 `烧饼论坛: OIDC 登录`，即可自动打开系统浏览器完成烧饼论坛 OIDC 授权登录。

![访客浏览与登录入口](./snapshots/登录.png)

> 插件已内置默认公开客户端 `client_id`（`zbDiShXUYhS-Dj0YqqYuMCQGXOqISRI4DqfqIHGuZLw`，无 `client_secret`，强制 PKCE `S256`）与本机回环回调 `http://127.0.0.1:17492/callback`，无需额外配置即可登录。  
> 如需替换为自己创建的 OIDC 应用：在烧饼论坛「个人设置 → 开发者应用」创建**公开客户端**（回调填写 `http://127.0.0.1:17492/callback`，勾选 `api:read` 与 `api:write`，无需 `api:messages`），再在 VS Code 设置 `sbbbs.oidc.clientId` 中填入即可。

---

### 2. 侧边栏主功能区（切版块 / 排序 / 发新贴 / 终端 TUI）

将鼠标移到「贴子列表」标题栏上方，从左到右依次提供：

1. **切换版块**：支持「全部版块」「今日热议」及论坛所有版块。
2. **切换排序方式**：在「最新回复 (`comment`)」与「最新发布 (`post`)」之间切换。
3. **发布新贴**：选择版块并打开临时 Markdown 草稿，写完点击顶部 CodeLens「发布新贴」或编辑器右上角发送图标提交（交易/拼车版块会自动跳转网页集市表单）。
4. **刷新贴子列表**：重新拉取当前版块最新列表（列表底部支持「加载更多贴子…」）。
5. **打开终端 TUI**：一键在 VS Code 集成终端内启动 Vim 风格 TUI，自动复用当前登录会话。
6. **账号状态 / 登录**：查看当前账号 UID、等级、未读通知数或退出登录。

![主功能区操作栏](./snapshots/主功能区.png)

---

### 3. 看贴、回复（Comment API）与通知提醒

点击任意贴子会在编辑区打开只读虚拟 Markdown 文档（`sbbbs:/topic/<id>.md`）：

- **主贴顶部操作栏**：提供 **`回复主贴`**、**`刷新贴子`**、**`浏览器打开`**（长贴还会显示 **`加载更多楼层`**）。
- **回复主贴**：点击顶部 **`回复主贴`**（或编辑器右上角回复图标），会在主贴下方弹出与楼层回复一致的 VS Code 原生内联回复框，输入 Markdown 后点击 **「发送回复」** 即可。
- **回复指定楼层 / 楼中楼**：将鼠标悬停在任意楼层（`### #1 ...`）或楼中楼（`> **#2** ...`）行号右侧的边槽上，点击出现的 **`+`** 按钮即可原位弹出回复框，提交时自动附加 `@用户名 #楼层号 ` 前缀。
- **长回复草稿**：如需编写包含多段代码的长回复，可通过命令面板 (`Ctrl+Shift+P`) 执行 **`烧饼论坛: 回复当前贴子（多行草稿）`**。
- **通知提醒**：在左侧「通知提醒」面板及底部状态栏显示未读数（不含私信）：
  - 点击标题栏刷新图标（`↻`）手动刷新，点击双勾图标可一键全部标为已读；
  - 点击单条未读通知会直接跳转到对应贴子与楼层，同时立即消除该条未读点；所有未读通知都读完后自动同步服务端已读状态。

![功能操作与 Comment API 回复](./snapshots/功能操作.png)

---

### 4. Markdown 双栏预览与 VS Code 内置看图

- 虚拟贴子文档为标准 Markdown，可点击编辑器右上角分栏预览（`Ctrl+K V`）对照阅读。
- 正文配图默认折叠为 `[查看图片](url)` 链接保持排版清爽；点击图片链接上方的 **`在 VS Code 中查看图片`** CodeLens，或 **`Ctrl+点击` `[查看图片]`**，即可在 VS Code 内置图片查看器中直接打开（支持 `.webp` / `.png` / `.jpg` / `.gif` / `.avif` 与缩放）。

![贴子浏览与内置图片查看](./snapshots/贴子浏览.png)

---

### 5. Vim 风格终端 TUI

点击侧边栏的终端图标（或运行 `node release/sbbbs-tui.js`）即可进入纯键盘流终端界面：

![终端 TUI 与 Vim 键位](./snapshots/TUI论坛，使用vim键位.png)

#### TUI 常用快捷键

| 视图 | 快捷键 | 功能 |
| :--- | :--- | :--- |
| 通用 / 列表 | `j` / `k`、`Ctrl+d` / `Ctrl+u`、`gg` / `G` | 上下移动 / 翻半页 / 跳到顶底 |
| 列表 | `Enter` / `l` | 打开选中贴子 |
| 列表 | `b` / `s` | 切换版块 / 切换排序（最新回复 ↔ 最新发布） |
| 列表 | `]` 或 `m` | 加载下一页 |
| 列表 | `n` | 发布新贴（选版块 → 标题 → 正文，支持 `Ctrl+E` 调外部编辑器） |
| 列表 | `N` | 打开通知列表 |
| 列表 | `L` / `R` / `o` | OIDC 登录或退出 / 刷新 / 浏览器打开原贴 |
| 详情 | `}` / `Tab`、`{` / `Shift+Tab`、`0` | 切换回复目标楼层 / 重置为主贴 |
| 详情 | `r` | 回复主贴或当前选中楼层（`Ctrl+E` 调外部编辑器写长文） |
| 详情 | `e` / `]` | 展开当前楼层更多楼中楼 / 加载更多楼层 |
| 详情 / 通知 | `h` / `Esc` / `q` | 返回上一视图 |
| 通知 | `Enter` / `m` | 直达贴子对应楼层 / 全部标为已读 |
| 全局 | `?` / `q` | 打开快捷键帮助 / 退出 |

#### TUI 命令行参数

```bash
node release/sbbbs-tui.js --help
node release/sbbbs-tui.js --topic 32441          # 直接打开指定 ID 的贴子
node release/sbbbs-tui.js --login                # 仅执行 OIDC 登录
node release/sbbbs-tui.js --logout               # 退出登录并清除本地会话
```

---

## 三、插件配置项

在 VS Code 设置中搜索 `sbbbs` 可按需调整：

| 配置项 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `sbbbs.baseUrl` | `https://sb.sb` | 论坛根地址（不含末尾斜杠） |
| `sbbbs.oidc.clientId` | 内置公开客户端 ID | OIDC 公开客户端 `client_id` |
| `sbbbs.oidc.clientSecret` | `""` | 留空即可（公开客户端无 secret） |
| `sbbbs.oidc.redirectUri` | `http://127.0.0.1:17492/callback` | 本地回环回调地址 |
| `sbbbs.oidc.scopes` | `openid profile api:read api:write offline_access` | 申请权限（不含私信 `api:messages`） |
| `sbbbs.topicLayout` | `tree` | 楼层排版：`tree`（楼中楼）或 `flat`（平铺） |
| `sbbbs.hidePinnedTopics` | `false` | 贴子列表是否隐藏置顶贴 |
| `sbbbs.pageSize` | `30` | 每页加载主题数量（10~50） |
| `sbbbs.notificationPollSeconds` | `180` | 轮询未读通知间隔秒数（`0` 禁用自动轮询） |
| `sbbbs.browserMode` | `external` | 浏览器打开原贴方式：`external`（系统浏览器）或 `integrated`（VS Code 内置浏览器） |
| `sbbbs.proxyUrl` | `""` | 可选 HTTP 代理（如 `http://127.0.0.1:7897`）；留空优先直连并在失败时自动回退系统代理 |

> **小提示**：如需调大贴子顶部操作项（CodeLens）的字体大小，可在 VS Code 设置中调整 `editor.codeLensFontSize`（例如设为 `14` 或 `15`）。

---

## 四、共享会话与安全说明

- 插件与终端 TUI 共用同一份配置与会话目录（Windows 位于 `%LOCALAPPDATA%\sbbbs-vscode\`，macOS/Linux 位于 `~/.config/sbbbs-vscode/`，可通过环境变量 `SBBBS_CONFIG_DIR` 覆盖）。
- `sb.sb` 的 OIDC Refresh Token 采用轮换与重放检测机制，本项目的核心层使用进程内队列 + 跨进程文件锁保护刷新过程，避免插件与 TUI 同时刷新导致令牌链被吊销。
- 首次发贴用户遇到 `posting_notice_required` 时会自动引导完成官方 30 秒发贴提示确认；触发 `paid_action`（如扣费挖坟等）时会给出浏览器打开兜底。

---

## 五、从源码编译与打包

### 环境要求

- **Node.js >= 20**（推荐 Node 22+）
- **VS Code >= 1.90.0**

### 1. 安装依赖与验证

```bash
git clone https://github.com/zmailday/sbbbs-vscode.git
cd sbbbs-vscode
npm install
npm run typecheck
npm test
```

> Windows PowerShell 若策略限制 `.ps1` 脚本，请将 `npm` / `npx` 替换为 `npm.cmd` / `npx.cmd`。

### 2. 编译源码

```bash
npm run build
```

编译产物会输出到 `dist/` 目录：
- `dist/extension.js`：VS Code 插件入口 bundle
- `dist/tui.js`：独立可执行的终端 TUI bundle

开发调试时可直接用 VS Code 打开仓库根目录，按 **`F5`** 启动 Extension Development Host（或运行 `npm run watch` 开启监听编译）。

### 3. 打包编译产物到 `release/` 目录

```bash
npm run package
# 同时复制 TUI 独立运行文件到 release/
cp dist/tui.js release/sbbbs-tui.js
```

Windows PowerShell 示例：

```powershell
npm.cmd run package
Copy-Item dist\tui.js release\sbbbs-tui.js -Force
```

打包完成后可在 `release/` 目录得到：
- `release/sbbbs-vscode-0.1.0.vsix`：VS Code 扩展安装包
- `release/sbbbs-tui.js`：单文件终端 TUI 客户端

---

## 六、目录结构

```text
.
├── src/
│   ├── core/          # 共享核心层（OIDC PKCE、自建 HTTP/TLS 传输、API 客户端、Markdown 转换、已读跟踪）
│   ├── extension/     # VS Code 插件（侧边栏列表/通知、虚拟文档、Comment API 回复、草稿、内置看图）
│   └── tui/           # 零依赖 Vim 风格终端 TUI（CJK 宽度排版、ANSI 渲染、键盘交互）
├── test/              # 单元与本地 Mock OIDC/API 端到端测试
├── snapshots/         # README 功能截图
├── release/           # 预编译发行产物（.vsix 与单文件 TUI）
├── esbuild.mjs        # esbuild 打包脚本
└── package.json       # VS Code 扩展清单与构建脚本
```

---

## License

[MIT](./LICENSE)
