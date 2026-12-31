# 烧饼论坛 VS Code 插件 (`sbbbs-vscode`)

在 VS Code 里浏览、发贴和回复[烧饼论坛（sb.sb）](https://sb.sb/)。

### 主要功能

- 侧边栏浏览贴子列表、切换版块与排序
- 贴子正文与楼层阅读，支持分栏预览及内置图片查看
- 主贴与楼层快捷回复，支持发布新贴
- 未读通知提醒，点击直达对应贴子和楼层
- 内置 Vim 风格终端 TUI，支持纯键盘操作

---

## 一、安装方式

### 1. 直接安装预编译包（推荐）

从 [GitHub Releases](https://github.com/zmailday/sbbbs-vscode/releases) 或本仓库 [release/](./release) 目录下载：

- **VS Code 插件（`.vsix`）**：
  - 图形界面：打开 VS Code 左侧「扩展 (`Ctrl+Shift+X`)」→ 点击右上角 `...` → **「从 VSIX 安装…」** → 选择 `sbbbs-vscode-1.0.0.vsix`。
  - 命令行安装：
    ```bash
    code --install-extension release/sbbbs-vscode-1.0.0.vsix
    ```
- **独立终端 TUI（可选）**：安装插件后可直接从侧边栏一键打开；如需脱离 VS Code 在系统终端运行（需 Node.js >= 20）：
  ```bash
  node release/sbbbs-tui.js
  ```

### 2. 从源码编译安装

见下方 [三、从源码编译与打包](#三从源码编译与打包)。

---

## 二、使用指南

### 1. 登录账号

点击 VS Code 左侧活动栏的 **「烧饼论坛」** 图标进入插件。

- 未登录时为访客模式，可直接看贴。
- 点击「通知提醒」中的 **「点击执行 OIDC 登录以查看通知」**，或点击底部状态栏 **`烧饼 (访客)`**，按浏览器提示完成授权即可登录。

![访客浏览与登录入口](./snapshots/登录.png)

---

### 2. 侧边栏操作

悬停在「贴子列表」标题栏上方，从左到右依次为：

1. **切换版块**（全部版块、今日热议及各版块）
2. **切换排序**（最新回复 / 最新发布）
3. **发布新贴**（选择版块后在草稿页填写标题与正文，点击发送图标发布）
4. **刷新贴子列表**（滚到底部可点击「加载更多贴子…」）
5. **打开终端 TUI**
6. **查看账号 / 退出登录**

![主功能区操作栏](./snapshots/主功能区.png)

---

### 3. 看贴、回复与通知提醒

点击列表中的贴子即可打开阅读：

- **主贴操作**：贴子顶部与最底部均提供 **`回复主贴`**、**`刷新贴子`** 与 **`浏览器打开`** 按钮；点击 **`回复主贴`** 弹出回复框，输入内容后点击 **「发送回复」** 即可。
- **回复楼层**：鼠标悬停在任意楼层或楼中楼行号左侧，点击 **`+`** 即可弹出回复框（自动带 `@用户名 #楼层号`）。
- **通知提醒**：在「通知提醒」面板查看未读消息，点击标题栏刷新图标可手动刷新，点击双勾图标可全部标为已读；点击单条通知直达对应楼层并消除未读点。

![功能操作与回复](./snapshots/功能操作.png)

---

### 4. 分栏预览与查看图片

- 点击编辑器右上角预览按钮（`Ctrl+K V`）可分栏阅读。
- 点击图片上方的 **`在 VS Code 中查看图片`**，或 **`Ctrl+点击` `[查看图片]`**，即可直接在 VS Code 内查看原图。

![贴子浏览与内置图片查看](./snapshots/贴子浏览.png)

---

### 5. 终端 TUI（Vim 键位）

点击侧边栏的终端图标即可在底部终端打开 TUI 界面：

![终端 TUI 与 Vim 键位](./snapshots/TUI论坛，使用vim键位.png)

| 场景 | 快捷键 | 说明 |
| :--- | :--- | :--- |
| 全局导航 | `j` / `↓`、`k` / `↑` | 向下 / 向上移动 |
| 全局翻页 | `PgDn` / `Ctrl+f` / `Space`、`PgUp` / `Ctrl+b` | 向下 / 向上翻整页 |
| 全局翻页 | `Ctrl+d` / `Ctrl+u`、`gg` / `Home`、`G` / `End` | 翻半页 / 跳顶 / 跳底 |
| 全局操作 | `]` / `R` / `o` | 加载下一页 / 刷新 / 浏览器打开 |
| 全局切换 | `b` / `n` / `N` / `L` | 切版块 / 发新贴 / 通知列表 / 登录或退出 |
| 全局返回 | `h` / `←` / `Esc` / `q`、`Q` | 返回上一页（列表页按 `q` 退出）/ 直接退出 |
| 贴子列表 | `Enter` / `l`、`s` | 打开选中贴子 / 切换排序 |
| 贴子详情 | `}` / `Tab`、`{` / `Shift+Tab`、`0` | 切换回复目标楼层 / 切回主贴 |
| 贴子详情 | `r` / `e` | 回复主贴或选中楼层 / 展开楼中楼 |
| 回复输入 | `Enter`、`Ctrl+Enter` / `Ctrl+S` | 换行 / 发布（`Ctrl+E` 可调外部编辑器） |
| 通知列表 | `Enter` / `l`、`m` | 打开对应贴子 / 全部标为已读 |
| 帮助 | `?` | 打开快捷键帮助 |

---

## 三、从源码编译与打包

需要 **Node.js >= 20** 与 **VS Code >= 1.90.0**。

```bash
git clone https://github.com/zmailday/sbbbs-vscode.git
cd sbbbs-vscode
npm install
npm run build
```

> Windows PowerShell 如限制 `.ps1` 执行，请改用 `npm.cmd` / `npx.cmd`。

- **本地调试插件**：用 VS Code 打开项目根目录，按 `F5` 启动调试窗口。
- **运行测试**：`npm run typecheck && npm test`
- **打包到 `release/` 目录**：
  ```bash
  npm run package
  cp dist/tui.js release/sbbbs-tui.js
  ```
  Windows PowerShell：
  ```powershell
  npm.cmd run package
  Copy-Item dist\tui.js release\sbbbs-tui.js -Force
  ```

---

## License

[MIT](./LICENSE)
