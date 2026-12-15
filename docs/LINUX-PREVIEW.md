# Linux X11 独立桌面预览

本地构建 `linux-shared-preview-20261214` 为 [#21](https://github.com/Yang-huai406/Codex-Whale-Public/issues/21) 增加 Linux 安装与独立桌面入口。此版本未发布，开发和自动检查在 Windows 完成，尚无 Linux 桌面实机验收。

## 初期范围

| 显示会话 | 范围 |
| --- | --- |
| X11 | 首期独立桌面预览；角色、气泡、菜单、拖动与本地设置 |
| Wayland 下的 XWayland | 强制使用 Electron X11 后端，作为实验范围单独验收 |
| 只有原生 Wayland | 不提供本版悬浮模式；缺少 X11 显示时明确报告错误 |
| 自动跟随 Codex | Linux 本版不支持，使用独立桌面模式 |

API 余额、订阅快照、本机 token、素材与设置复用已有数据逻辑，仍受服务商接口和本机官方记录的限制。独立桌面无需先注册 Codex 插件；聊天中的技能/MCP 调用仍需要相应插件注册。

## 安装与启动

准备 Linux x64 或 arm64、包含 npm 的 Node.js 24 或更新版本，以及可用的 X11/XWayland 显示。Electron 44.3.0 运行时首次安装需要联网，压缩包不是离线程序。发行版还需满足 Electron 的共享库及 Chromium 沙箱条件。

将安装包完整解压到固定目录，保留其中 `api-balance-whale` 目录，进入该目录运行：

```sh
node scripts/install-linux.mjs --check
node scripts/install-linux.mjs
node scripts/probe-linux.mjs
node scripts/control.mjs desktop
node scripts/control.mjs status
```

安装器准备桌面运行时并记录当前源码目录，不移动或覆盖其他插件，不默认自动启动。以后启动仍使用上述 `desktop` 命令。状态应对应当前构建 `linux-shared-preview-20261214`，不能仅凭旧磁盘记录判断已启动。

需要下次登录自动启动时，用 `node scripts/install-linux.mjs --autostart` 安装本插件的 XDG autostart 条目。它不要求 systemd 用户服务。不要在安装后移动或删除记录的源码目录；更新时将新包解压到新目录，再运行新目录的安装器；不要提前覆盖运行中的旧源码。旧源码已被覆盖或构建与旧配置不一致时，安装器会在停止/写入前拒绝。

```sh
node scripts/control.mjs stop
node scripts/control.mjs restart
```

`stop` 应停止本插件及其监督器，保持停止；`restart` 应显式重新启动。监督器只管理自己创建的子进程，崩溃重启有次数和退避上限。

## 点击区域与排错

Electron 始终选择 X11 后端。工作区窗口通过区域裁剪限定角色、气泡和菜单的绘制与输入区域，透明区域不应遮挡底层窗口；裁剪失败时保持隐藏并报告错误。菜单可编辑文本，角色可在桌面范围内拖动。

缺少 `DISPLAY`、XWayland、Node/npm、运行时或共享库时，先按预检提示解决环境问题。只有 Wayland 的会话需安装/启用 XWayland 或切换到 X11。预检不代表实际桌面交互已通过。

保留 Chromium 沙箱、上下文隔离和禁用 Node integration；不自动添加 `--no-sandbox` 或使用 root 启动来绕过环境错误。遇到沙箱不可用时检查发行版的用户命名空间/沙箱配置。

## 回滚与验收

安装完成后保存输出的私有回执路径。回滚或卸载使用该次回执：

```sh
node scripts/rollback-linux.mjs --receipt "本次回执路径"
node scripts/uninstall-linux.mjs --receipt "本次回执路径"
```

回滚恢复该次安装之前的程序引用和启动配置；卸载移除本安装拥有的启动项。账户设置、素材、账本和升级后的气泡内容保留。回执中含本机路径，不应公开。

最低实机验收需一个 Linux x64 的 X11 桌面：点击角色/气泡/菜单、透明区穿透、连续拖动、编辑保存、重启、停止后不复活、故障恢复、升级和回滚。XWayland 应在实际 Wayland 桌面另测；headless 或 Windows 模拟不能替代这两项。

相关 API 边界见 [Electron BrowserWindow](https://github.com/electron/electron/blob/v44.3.0/docs/api/browser-window.md)、[Screen](https://github.com/electron/electron/blob/v44.3.0/docs/api/screen.md) 与 [Sandbox](https://github.com/electron/electron/blob/v44.3.0/docs/tutorial/sandbox.md)。`setShape` 在 Linux 属于实验 API，不承诺所有窗口管理器的行为一致。
