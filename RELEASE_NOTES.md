# Codex-v0.4.1

当前安装包为 `Codex-v0.4.1.zip`，源码包为 `Codex-v0.4.1-source.zip`；程序与插件版本 `0.4.1`，构建 `release-candidate-041-20261215`。正式发行标签 `codex-v0.4.1`。维护者已确认正式上传；安装包与源码、校验和见[本版 Release](https://github.com/Yang-huai406/Codex-Whale-Public/releases/tag/codex-v0.4.1)。构建标识保留已测试运行基线的名称，远端发布状态以该页面为准。

本版整合已验证的主轮统一提示与四项稳定性修复，保留此前 API 余额、订阅额度、共享后续气泡、角色、音效、本地工坊和 Linux X11 预览。

## 主要变更

- 普通与 Ultra 都在主轮结束后统一提示，合并可可靠归属的子代理用量；余额轮询继续记账，不再中途弹消费气泡。
- 主轮结束前发现新会话并完成追赶，已知未结束子代理最多等待 3 秒；用量不完整/价格缺失保持未知，晚到记录只修订账本，不重复提示或音效。
- 修正逻辑尺寸不变、仅像素取整或采样版本变化引起的误隐藏，保留真实区域故障、DPI/尺寸改变及渲染异常保护。
- 提供显示/隐藏快捷键设置、禁用及恢复默认；冲突/保存失败保留旧键，启动占用保留配置，关闭子设置框保留父窗口键盘焦点。
- Windows 窗口发现按轮查询当前会话，使用原生查询筛选候选，避免重复托管查询。
- 固定余额显示与 Codex 会话来源隔离；没有匹配的会话余额连接时只记录 token，不把固定钱包当作会话账单。
- 整理公开安装/源码包、详细使用说明、开发历程、issue 对应与已知问题，排除私人设置、账本、会话、回执、缓存及 Git 历史。

## Issue 对应与边界

本版解决 [#13](https://github.com/Yang-huai406/Codex-Whale-Public/issues/13) 音效设置、[#14](https://github.com/Yang-huai406/Codex-Whale-Public/issues/14) 订阅气泡、[#15](https://github.com/Yang-huai406/Codex-Whale-Public/issues/15) 长日志额度尾读、[#28](https://github.com/Yang-huai406/Codex-Whale-Public/issues/28) 快捷键；[#20](https://github.com/Yang-huai406/Codex-Whale-Public/issues/20) 高 DPI 已有量化修复但原设备验收待补；[#21](https://github.com/Yang-huai406/Codex-Whale-Public/issues/21) 是 Linux X11 独立预览，原生 Wayland与自动跟随未实现。

刷新、Windows 查询和来源隔离参考 [PR #19](https://github.com/Yang-huai406/Codex-Whale-Public/pull/19)、[PR #30](https://github.com/Yang-huai406/Codex-Whale-Public/pull/30)、[PR #32](https://github.com/Yang-huai406/Codex-Whale-Public/pull/32) 的对应问题；本包实现不代表这些 PR 已合并。维护者以 `not_planned` 关闭的验收/调查事项，不计作已完成硬件验收。

退款/跨日统计边界、Mac 调度中心、全部显示器/显卡和真实账号验收继续保留。完整表见 [本版 issue 状态](docs/ISSUE-STATUS-0.4.1.md)、[已知问题](docs/KNOWN-ISSUES-0.4.1.md)。

## 使用、测试与恢复

Windows 需要 Codex 插件 CLI、含 npm 的 Node.js 24+ 和首次下载 Electron 的网络。完整解压后运行 `安装插件.cmd`，保存自己本次安装的私有回执；核对 `buildRevision: release-candidate-041-20261215`，新建聊天加载技能/MCP。ZIP 不是离线 EXE。

普通多工具任务和 Ultra 子代理任务执行中不应反复弹消费记录，主轮结束后出现合并提示。取消报告已记录用量，金额未知不是零；“期间账户新增消耗”不是精确本轮账单，实际服务端扣费时机由服务端决定。

功能基线有 724 项自动测试、12 项发行隐私门禁和 4 个实际 Electron 气泡场景通过，Windows 原生区域/快捷键验证通过。最终包的元数据、哈希、解压与安装预检另见 [测试说明](docs/TESTING-0.4.1.md) 与成品验证报告，历史数量不累加。Mac、Linux 原生桌面、175% 实际显示器、真实订阅和长期稳定性未在本轮验收。

Windows 先运行自己的 `rollback-package.ps1 -CheckOnly`，核对回执目标后再执行回滚；默认保留最新设置、素材和账本。Mac/Linux 按自己的对应回执恢复，不能使用维护者备份。完整步骤见 [README](README.md)。

[开发历程](docs/DEVELOPMENT-0.4.1.md) · [隐私范围](docs/PRIVACY-0.4.1.md) · [正式发布材料](docs/GITHUB-RELEASE-0.4.1.md)

## 来源与历史

维护仓库为 [Yang-huai406/Codex-Whale-Public](https://github.com/Yang-huai406/Codex-Whale-Public)，沿用 [MeteorNOX](https://github.com/MeteorNOX) 上游项目来源和素材条款，保留 [1llysviel](https://github.com/1llysviel) 的[macOS PR #128](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/pull/128) 代码与署名。

下文是历史构建摘要，只记录功能演进；不据此认定同名远端 Release 当前存在，也不把历史验证数字相加到本版。

---
# 历史构建摘要

## Codex v0.2 与 v0.3 适配阶段

从上游小鲸鱼界面和素材发展为独立 Electron 桌面挂件，通过本机监视器与 Codex 同启停，显示当前 API 余额及 USD/CNY 参考换算。随后加入角色、音效组、自定义气泡、本地工坊和位置记忆，修正最小化/恢复、点击区域与取消事件处理。macOS PR #128 的探针和 LaunchAgent 分支持续保留。

这些阶段的文件名和内部版本并不总是一一对应；具体来源与阶段记录见 [开发历程](docs/DEVELOPMENT-0.4.1.md)、[来源记录](PROVENANCE.md)。

## v0.4 fixed 与自动检测阶段

完善多 provider/profile/project 来源读取、命名跟随/固定余额连接、独立 GET/POST JSON 与专用认证、有界自动探测和候选确认。金额按协议区分账户资金、key 限额、不限额及待确认，协议/单位/范围改变建立新基准，不把原始 quota 或未知字段猜成金额。

同时改进本机订阅窗口和 token、提示队列、连击处理、位置恢复与汇率。说明见 [fixed 自动检测](docs/AUTO-PROBE-FIXED.md) 和 [余额连接](docs/PROVIDER-CONNECTIONS-0.4.1.md)。

## fixixed 与 fixed 重建阶段

历史 `surface-audio-fix-20261007` / `fixed-rebuild-20261010` 构建改进 Windows 原生区域验证和有界恢复，处理真实窗口身份、尺寸、DPI 与证明代次，防止未验证区域持续遮挡桌面。按下/松开采用 8ms 过渡和密集声音合并，保留实际点击、任务整组音效和设置试听。

之后处理平移时的误撤销、高 DPI 像素量化、订阅长日志尾读及强制刷新。其功能与测试属于历史本地实现记录，不在本页断言存在同名公开 Release。详见 [白屏与音效专项](docs/SURFACE-AUDIO-FIX-20261007.md)、[fixed 重建](docs/FIXED-REBUILD-20261010.md)。

## linux-shared-preview-20261214

API 与订阅保留独立额度首屏，后续序列和模块库共用，完善旧配置迁移、冲突保护与兼容导出。加入 Linux X11 独立桌面安装、手动启停和可选 XDG autostart；XWayland 为实验，原生 Wayland 与自动跟随未实现。

这一阶段的稳定快照用于后续可回滚试修；没有因此取得 Linux/Mac 实机验收。见 [共享气泡](docs/SHARED-BUBBLES.md)、[Linux 预览](docs/LINUX-PREVIEW.md)。

## turn-end-preview-20261215

在独立副本中完成主轮结束统一提示、子代理归属与晚到修订、快捷键、Windows 查询、固定钱包来源隔离和偶发闪动修复。功能基线经过自动测试及 Windows 隔离窗口验证，并保留原稳定版本恢复路径。

本次 `Codex-v0.4.1` 正式版本以该功能基线整理公开材料，保留其构建标识以区分旧包；维护者已确认正式上传。