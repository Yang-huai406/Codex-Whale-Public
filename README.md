# API 余额小鲸鱼 · Codex-v0.4.1

跟随 Codex 窗口显示 API 余额、账户已观测消费和本机 token，也可查看 Codex 订阅额度快照，或作为独立桌面挂件使用。支持角色与动图、共享后续气泡、音效、快捷键、位置记忆和本地素材工坊。

> **Codex-v0.4.1 是维护者确认的正式版本。** 从[本版 Release](https://github.com/Yang-huai406/Codex-Whale-Public/releases/tag/codex-v0.4.1)下载 `Codex-v0.4.1.zip` 和对应源码包，核对随包 SHA-256。发行标签为 `codex-v0.4.1`；构建标识仍为 `release-candidate-041-20261215`，用于识别已测试的同一运行基线，不代表当前发布渠道。远端附件与发布时间以 Release 页面为准。

| 标识 | 本包内容 |
| --- | --- |
| 安装包 | `Codex-v0.4.1.zip` |
| 对应源码包 | `Codex-v0.4.1-source.zip` |
| 程序与插件版本 | `0.4.1` |
| 构建标识 | `release-candidate-041-20261215` |
| GitHub 标签 | `codex-v0.4.1` |
| 插件 ID | `api-balance-whale` |
| 维护仓库 | [Yang-huai406/Codex-Whale-Public](https://github.com/Yang-huai406/Codex-Whale-Public) |

版本号与构建标识共同确定安装内容。历史 fixed、fixixed、linux-shared 和 turn-end 构建也可能使用内部版本 `0.4.1`，不能仅按版本号混用文件或校验值。

[安装与首次使用](#2-windows-安装与首次使用) · [日常操作](#3-日常界面与显示控制) · [余额连接](#5-api-余额设置与自动检测) · [订阅额度](#6-codex-订阅模式) · [自定义素材](#7-角色气泡与本地创意工坊) · [升级与回滚](#10-升级停用与回滚) · [常见问题](#11-常见问题) · [本版修复](docs/ISSUE-STATUS-0.4.1.md)

## 1. 功能与运行范围

| 功能 | 如何使用及范围 |
| --- | --- |
| API 余额 | 从明确配置的余额接口查询，区分账户余额、密钥额度、不限额与未确认状态；没有接口时保留本地功能。 |
| 账户消费记录 | 按同一计量口径的累计消耗或余额变化观察，提供今日、近 7 天、历史账户和模型估算明细。 |
| 整轮用量提示 | 普通模式和 Ultra 都在主轮结束后统一提示，合并可可靠归属的子代理 token；余额轮询不再中途弹消费气泡。 |
| Codex 订阅 | 显示本机记录中的 5 小时与周额度窗口、重置时间及快照时间；另列本机 token，不把两者互相换算。 |
| 角色和气泡 | 选择、导入和管理图片/动图，编辑额度首屏与后续台词。API 和订阅的后续内容及模块库共用。 |
| 音效与手感 | 按下、松开和任务状态音效，事件音量、预设音色、按压手感和可选最短播放时间。 |
| 显示控制 | 跟随 Codex或独立桌面、拖动与缩放、位置记忆、吸附与翻转、托盘恢复、可编辑显示/隐藏快捷键。 |
| 本地创意工坊 | 导入/导出角色、气泡图片、音频片段和音效组 JSON 包，不是在线素材市场。 |
| 汇率 | USD/CNY 参考显示换算、缓存状态与主动刷新；账本保留接口原币种。 |

Windows 提供桌面组件、插件注册和自动跟随安装。macOS 保留已有 Swift 探针与 LaunchAgent 实现；Linux 提供 X11 独立桌面预览。当前 Windows 验证不代表 Mac、Linux、全部 DPI/显卡、真实订阅账号或长期运行已验收。

## 2. Windows 安装与首次使用

### 准备条件

- 支持插件的 Codex 桌面应用，以及支持 `plugin add` / `plugin list` 的 Codex CLI。安装器优先查找桌面应用随附的 CLI。
- **Node.js 24 或更新版本，包含 npm。** 普通安装不需要 Python，也无需手动在插件目录执行 `npm install`。
- 首次安装需要联网下载 Electron。ZIP 包含插件代码和素材，**不包含 Electron 运行时，不是离线 EXE**。
- Windows 安装/回滚入口使用系统 `powershell.exe`，不要改用 `pwsh`。

先在终端检查：

```powershell
node --version
npm --version
```

Node 主版本应至少为 24。安装或更新 Node 后重新打开终端，让新进程读取环境变量。

### 完整安装

1. 用本包附带的 SHA-256 文件核对 `Codex-v0.4.1.zip`，完整解压到固定目录，进入其中的 `api-balance-whale` 文件夹。
2. 保留旧安装和自己的备份，双击 **`安装插件.cmd`**。不要在 ZIP 内运行，也不要只复制某一个脚本。
3. 等待依赖检查、旧安装备份、桌面运行时安装、插件注册和自动跟随任务配置完成。
4. 保存安装器输出的 **Private rollback receipt** 路径。它指向这次安装的 `installation.json`，供你自己的回滚使用。
5. 打开 Codex。需要聊天加载新版技能/MCP 工具时，新建一个 Codex 聊天。
6. 点击角色旁的菜单按钮，进入 **设置 → API 设置**，按第 5 节检测余额接口；使用订阅登录时可以直接切换 **Codex 订阅**。

默认代码目录是当前用户的 `~/plugins/api-balance-whale`，个人数据与代码分开保存。安装器只处理本插件的个人市场条目，不应移除其他插件。

先做只读安装预检，在解压后的插件目录运行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install-package.ps1 -CheckOnly
```

预检通过后去掉 `-CheckOnly` 执行安装。找不到正确 CLI 时，可用 `-CodexCli` 指定已有 CLI；例如下面是占位路径：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install-package.ps1 -CodexCli "C:\path\to\codex.exe" -CheckOnly
```

如果原自动跟随任务具有需要保留的自定义触发条件，可在匹配本插件的现有任务上使用 `-KeepExistingTask`；先加 `-CheckOnly` 预检。此选项不能复用其他程序的任务。

### 检查是否生效

在已安装插件目录运行：

```powershell
node .\scripts\control.mjs status
```

应看到 `version: 0.4.1` 与 `buildRevision: release-candidate-041-20261215`。Windows 正常显示时，`rendererReady` 和 `surfaceGuard.verified` 应为 `true`，`surfaceGuard.failure` 应为 `null`。启动瞬间、实际尺寸或 DPI 改变时可短暂重新验证。

此前主动暂停/退出过挂件时，安装保留你的选择。双击 **`启动桌面挂件.cmd`** 或执行 `node .\scripts\control.mjs open` 恢复；确实希望安装同时恢复时才使用安装参数 `-Resume`。监督器正在等待 Codex 窗口，不等于已验证可见挂件：打开 Codex并恢复显示后再次检查。

状态和安装输出可能含本机路径或连接信息，反馈问题时只摘取脱敏版本、构建、错误类别和相关状态字段。

## 3. 日常界面与显示控制

点击角色查看当前模式的额度气泡；点击角色旁的菜单按钮，顶部切换 **API 余额 / Codex 订阅**，下方切换 **概览 / 用量 / 设置**。

| 位置 | 操作 |
| --- | --- |
| 概览 | 查看当前余额或订阅窗口、今日已观测消耗和本轮状态；点击“刷新”主动读取。 |
| 用量 | API 模式查看今日、近 7 天、全部记录及历史账户，配置余额预警和每日预算；订阅模式查看本机 token。 |
| 设置 | 配置余额连接、角色、气泡、大小、音效及本地素材。 |
| 拖动角色 | 调整挂件位置；大小、吸附和翻转在设置中调整。位置会记忆，临时缩小宿主窗口不应覆盖原位置意图。 |
| 点击额度气泡/本轮提示 | 进入共享的后续台词或自定义内容。自动超时只关闭，不自动追加下一句。 |
| 隐藏菜单按钮 | 设置中启用后，右键角色仍可唤出菜单。 |
| 显示/隐藏 | 托盘中恢复显示，或使用已注册的全局快捷键。 |
| 独立桌面 | 双击 `进入独立桌面.cmd`，或使用 `desktop` 命令；回到跟随模式使用 `follow` 命令。 |

常用命令在插件目录执行：

```powershell
node .\scripts\control.mjs open
node .\scripts\control.mjs desktop
node .\scripts\control.mjs follow
node .\scripts\control.mjs reset-position
node .\scripts\control.mjs status
```

`reset-position` 用于位置异常；`open` 恢复本插件，不修改 Codex 模型或 API 配置。退出挂件只停止观察，不会取消 Codex 正在进行的请求。

窗口跟随与余额连接的“跟随/固定”是不同设置。Windows 中最小化 Codex 时挂件隐藏，恢复时重新显示；真正区域故障或渲染异常也可能暂时隐藏并有限恢复。不要通过关闭原生区域保护强行显示。

本产品保留明确关闭、角色交互和已有超时机制，**不采用全局空白点击统一关闭**。需要关闭气泡或菜单时使用其关闭按钮或对应操作。

### 快捷键

在 **设置 → 音效、提示与手感 → 显示 / 隐藏快捷键设置** 中编辑、禁用或恢复默认，然后保存。默认 Windows/Linux 为 `Ctrl+Alt+W`，macOS 为 `Cmd+Option+W`；实际能否注册取决于系统及其他程序占用。

支持带修饰键的常用组合或 F1–F24。保存时先检查新键能否注册；注册冲突或保存失败会保留原可用键。启动时已保存的自定义键被占用，也会显示并保留该配置。取消或 Esc 放弃草稿；快捷键设置独立保存，不跟随父音效窗口的草稿。

Windows 的 `Ctrl+Alt+Shift+F10` 用于显示诊断，不能改绑成普通显示/隐藏键。诊断目录可能包含私人运行信息，不要原样上传。

## 4. 金额、token 与整轮提示怎样理解

### 三种数据分别统计

- **账户余额/密钥额度**：接口返回的资金或限额。密钥不限额不等于账户资金无限。
- **账户已观测消费**：同一计量口径的有效样本之间，累计消耗增加或余额下降形成的正消费观察。
- **本轮 token/费用估算**：本机任务事件及可选模型价格。金额可以未知，不能把未知显示成零，也不能把估算当成官方账单。

首个有效余额样本建立基准；此后默认约每 60 秒刷新，任务起止及主动刷新也会查询。换账户、协议、字段单位或计数器时重建基准，不直接相减不同口径。

账户消费可能包含其他聊天、设备或延迟入账。余额差分不能可靠拆分同时发生的消费、充值和退款；跨日没有观测的区间归再次观测日，旧历史不猜测重算。以服务商完整流水为准。

### 普通与 Ultra 的提示规则

余额轮询继续更新实时余额和每日账本，**不再触发执行中的消费气泡**。普通模式和 Ultra 都在主轮终止后统一提示，合并可可靠归属的子代理 token。

主轮结束时，已知子代理尚未结算会最多等待 3 秒。扫描或子任务用量仍不完整时，保留已记录 token，整体金额显示未知；晚到记录只修订同一账本，不再弹出或重复播放提示音。失败/取消也报告已记录用量，不代表免费；取消不播放成功音效，只有明确拥挤造成最终失败才使用“挤不进去...”提示。

完整 token 和模型价格可形成费用估算。气泡中的 **“期间账户新增消耗”** 只是主轮期间的账户变化，不能认定为该轮精确账单。本插件调整的是汇总与通知时机，服务端实际扣费时机仍由服务端决定。

菜单中的 **每轮消耗提示** 控制本轮提示；**任务结束音效** 和总音量控制声音。多个不同用户主轮结束各有自己的记录，不应误认为同一轮分段。

目前 `last-turn` 仍为单条通知槽：多个独立聊天几乎同时结束且早于界面轮询时，较早气泡可能被覆盖，账本记录仍保留。详见 [已知问题](docs/KNOWN-ISSUES-0.4.1.md)。

### 可选费用估算与显示币种

在 **API 余额设置 → 每轮费用估算（可选）** 展开价格表。模型名称须与 Codex 记录完全一致，填写输入、缓存命中和输出价格，单位为每百万 token；缓存写入价格可选，缺省沿用输入价格。一次保存只更新填写的模型，全部留空保留现有价格；删除时只填模型名称并勾选删除。价格币种使用 API 设置中的币种，不能把 USD 价格误填成 CNY。

主轮包含多个模型时，每个模型都需要完整有效价格；推理输出属于输出 token 子集，不重复计价。服务商折扣、倍率、缓存策略和账单延迟可能使估算不同于实际账单。

菜单 **显示币种** 可切换 USD/CNY，**刷新汇率** 旁的灰色感叹号展开汇率日期、缓存与检查状态。参考汇率只影响显示，不改变账户账本或推理价格，不能用来修正接口的错误单位。DeepSeek 峰谷提示仅对已识别的官方直连和有效规则展示，不套用中转站；规则过期时显示需更新，以官方定价为准。

## 5. API 余额设置与自动检测

### 第一次设置

1. 保持 Codex 原有模型和认证配置，不为了余额展示更换推理连接。
2. 打开 **API 设置**，选择 **跟随 Codex 配置**，点击 **重新检测接口**。
3. 有可靠字段、币种、单位和额度范围证据的命中可自动生效；出现候选时先对照服务商文档和账单页，再点击 **确认并使用**。
4. 没有可靠接口时选择 **不查询余额**，继续使用本机 token、任务、角色、气泡及已有历史。

| 结果 | 含义与操作 |
| --- | --- |
| `matched` | 证据完整。自动模式使用已识别规则；如果正在编辑草稿，仍须保存草稿。 |
| `candidate` | 存在币种/单位/范围假设。核对一致后使用确认按钮；没有按钮时通常缺少关键证据，不能强行把原始数值当钱。 |
| `not-found` | 不符合已实现协议或没有余额 API；不是零余额。 |
| `auth` | 认证或权限不正确；推理请求可用不代表余额接口权限可用。 |
| `retry` | 网络、限流或服务暂时失败；等待退避后再试。 |
| `none` / `unsupported` | 不查询或不支持余额，保留本地记录，不新增余额差分消费。 |

“OpenAI-compatible”通常只说明推理请求兼容，不保证存在标准余额接口。官方 OpenAI 普通 API key 没有本插件已验证的余额查询入口，可查看官方账单页面。

“预览当前接口”测试规则；“重新检测接口”清除识别缓存，但不会把显式协议自动改回自动模式。需要自动探测时先选择自动协议。预览会访问余额接口，但不保存草稿、不记账、不触发消费提示；确认并保存后才正式使用。候选绑定当前来源、有有效期，切换来源或重新预览后不能复用旧结果。

### 跟随来源和固定钱包

小鲸鱼读取 `CODEX_HOME/config.toml`，默认是 `~/.codex/config.toml`；可在自己的设置中指定项目目录及 profile。项目 `.codex/config.toml` 按表合并。profile 优先使用小鲸鱼明确选择，其次运行进程的 `CODEX_PROFILE`，再其次配置文件的 `profile`。

这是本插件的读取范围，不包含 Codex 所有配置层及 CLI 临时覆盖；“跟随”不保证等于聊天最终使用的临时连接。选中的 provider 不存在时明确失败，不悄悄回退到另一服务商。

| 模式 | 设置方式 |
| --- | --- |
| 跟随 Codex | 命名余额连接按实际 provider ID/profile 匹配；没有 profile 时留空。用配置原值，不用服务商显示名称替代 ID。 |
| 固定连接 | 显示指定钱包，填写自己的完整基准地址、认证引用和余额规则；不继承另一 provider 的密钥。 |

**固定钱包显示与会话来源已经隔离。** 固定连接不决定 Codex 会话的模型、token 或任务账本；没有与会话来源匹配的余额连接时只记录本机 token，不请求固定钱包冒充任务账单。切换来源不重新分配旧记录。

私密连接规则默认隐藏，明确编辑时点击 **载入规则**。表单填写环境变量名称，不返回真实密钥；旧字段留空通常表示保留，清除应使用相应恢复默认操作再保存。项目配置不能自行授权把全局凭据发到新域名。

### 自定义 GET/POST 接口示例

以下域名、字段和环境变量名均为占位示例，需要替换为自己服务文档中的规则。

假设 `GET https://billing.example.test/wallet` 返回：

```json
{"wallet":{"remaining":12.5,"spent":3.25}}
```

1. 在系统当前用户环境变量中设置专用变量，例如 `WALLET_BALANCE_KEY`，真实值只保存在本机。重启挂件及启动它的进程，让其读取新变量；必要时重新登录系统。
2. 新建固定连接，基准地址按自己的服务填写，例如 `https://api.example.test/v1`。
3. 选择 **自定义 JSON**，填写余额 URL、GET 方法和 **Bearer 环境变量**，变量名填 `WALLET_BALANCE_KEY`。
4. 余额字段填 `wallet.remaining`，累计消耗字段填 `wallet.spent`，币种按文档选 USD，两个金额系数均为 1，范围选账户余额。
5. 预览并对照服务商页面；核对字段、币种、范围和单位后确认、保存。没有可靠累计消耗字段就留空。

POST 接口选择 POST 方法，按文档填写非敏感 JSON 请求体；指定认证头可使用环境变量引用。秘密请求头/查询参数使用 `envHeaders` / `envQuery` 映射到变量名，不把值写进 URL 或 JSON。GET 不带请求体。跨域余额接口须显式专用认证，不能继承推理 key；只允许 HTTPS，本机回环例外，重定向会被拒绝。

原始 quota 必须有明确单位与换算比例。不要根据数值大小猜测不限额，不要用显示汇率修复错误单位。修改请求或金额口径后重新预览确认，首个正式样本建立新基准。

支持范围及高级规则见 [余额连接说明](docs/PROVIDER-CONNECTIONS-0.4.1.md)、[自动检测说明](docs/AUTO-PROBE-FIXED.md) 和 [公开协议依据](docs/BALANCE-PROTOCOL-SOURCES.md)。常见协议包括 NewAPI/OneAPI 配额、兼容账单及部分官方余额/密钥接口；管理接口需要明确专用权限，不用普通推理凭据盲试。

## 6. Codex 订阅模式

菜单顶部选择 **Codex 订阅**。概览显示本机官方记录中的 5 小时、周额度窗口、剩余比例、重置时间和观测时间；用量页另列本机滚动 5 小时、近 7 天 token 与输入/输出等分项。

没有快照时显示未观测；旧快照显示待更新，不说明订阅到期，也不捏造新的官方观测时间。只有达到真实窗口重置时间才提示需要新快照。非订阅登录不会把旧订阅快照当作当前额度。

手动刷新会重新扫描本机记录，穿过前后端缓存；日志尚未更新时仍显示旧观测时间。额度尾读与 token 扫描分别标记完整性，部分扫描未读到用量不能报告确定的零。缓存输入、推理输出可能是输入/输出的子集，不要重复相加。

本机 token 不是官方剩余 token，不覆盖其他设备，也不能推算订阅资金。订阅与 API 余额是独立数据。订阅模式同样接收主轮结束后的合并用量提示。

## 7. 角色、气泡与本地创意工坊

### 角色与气泡

在角色列表选择内置或导入的图片/动图，通过素材管理重命名、置顶或删除自定义项。缺失图片会回退可用默认角色；导入后按界面格式、大小和动画帧数限制处理。

在 **设置 → 声音与气泡 → 自定义泡泡** 中编辑文字、金额/额度、图片和链接等模块，并保存：

- 第一屏属于当前账户模式，API 展示金额，订阅展示额度窗口。
- 第二屏及之后、模块库是 API 与订阅共用内容，在一个模式保存后另一个模式也使用该内容。
- 点击额度气泡或本轮提示进入同一套后续内容，超时只关闭。
- 多个编辑窗口使用保存版本检查；旧窗口保存发生冲突时保留草稿，重新打开读取最新配置后再保存。

首次升级会合并旧 API/订阅后续内容，保留各自首屏、顺序和权重，对完全相同的项去重；损坏或超出限制会明确报错，不静默截断。迁移与程序回滚见 [共享气泡](docs/SHARED-BUBBLES.md)。

### 分享本地素材

打开 **本地创意工坊**：

1. 先在角色、音效或资源管理中导入自己有权分享的素材。
2. 点击 **导出本地素材**，生成 `whale-workshop.json`。
3. 接收者选择该 JSON，检查素材清单，再点击 **导入所选包**。
4. 导入成功后点击 **重新加载素材列表**，到角色/音效列表或气泡图库选择。导入不会自动替换正在使用的角色。

工坊只支持小鲸鱼工坊 JSON，最大 24 MiB；不能导入 DSH 插件 ZIP 或安装程序。重名素材以新编号保存，不导入 API 配置、账本或聊天。工坊素材可能包含私人文字、图像或元数据，分享前自己核对，不直接分享个人数据目录。

## 8. 音效、提示与手感

菜单选择音效组，或打开 **音效、提示与手感** 调整按下、松开、完成、取消、拥挤失败的事件音量与预设。总音量控制全部事件，静音/音量 0 不播放。任务结束音效可选择整组或单个音频，和交互音效分开调度。

**按下音效最短播放时间** 默认 0ms，可主动设为 0–600ms；升级不覆盖已有保存值。**试听点按** 使用草稿，保存后生效，取消/Esc 放弃；关闭、隐藏或取消后不迟到补播。

按下/松开保留 8ms 短过渡；90ms 内极密按下声音及配对松开会合并，实际点击和动画仍处理。长按松开及时淡出，超过 250ms 才准备好的交互声丢弃，不排队补叫。慢点、连点、长按、任务完整声音和设置试听应分别测试；数字波形检查不代替实际设备听感。

失败/取消不显示独立趣味气泡。只有明确拥挤导致最终失败才提示“挤不进去...”，取消优先于此前拥挤错误。此行为仍受相关提示与音效开关控制。

## 9. macOS 与 Linux 安装

### macOS

保留 [1llysviel](https://github.com/1llysviel) 的[上游 macOS PR #128](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/pull/128)：Swift 窗口探针、独立 Electron bundle、LaunchAgent 与 Unix socket。当前包没有 Mac 实机验收。

准备 Codex、Node.js 24+（含 npm）和 Xcode Command Line Tools。完整解压到新的固定目录并保留旧目录，双击 **`安装 Mac 自动跟随.command`**；执行位丢失时，在该目录运行：

```sh
node scripts/install-macos.mjs
node scripts/probe-macos.mjs
node scripts/control.mjs status
```

安装器安装桌面组件和 LaunchAgent，**不自动注册 Codex 插件市场的技能/MCP**。桌面挂件与聊天插件注册是两个步骤；本版完整 Mac 插件注册集成仍需对应环境验证。

使用 `进入独立桌面.command` 或 `node scripts/control.mjs desktop` 独立启动。回滚使用 `回滚 Mac 更新.command` 或 `node scripts/rollback-macos.mjs`，按自己的 Mac 回执恢复，保留最新设置、素材和账本。Spaces、全屏、多屏、睡眠和长期运行仍待实测，详见 [macOS 说明](docs/MACOS.md)。

### Linux X11 独立桌面预览

准备 Linux x64/arm64、Node.js 24+（含 npm）、可用的 X11/XWayland 显示，以及 Electron 所需共享库和 Chromium 沙箱环境。首次安装 Electron 需要联网，不使用 root 或自动添加 `--no-sandbox` 绕过环境错误。

完整解压到固定目录，进入 `api-balance-whale`，运行：

```sh
node scripts/install-linux.mjs --check
node scripts/install-linux.mjs
node scripts/probe-linux.mjs
node scripts/control.mjs desktop
node scripts/control.mjs status
```

默认手动启动；需要登录自动启动时使用 `node scripts/install-linux.mjs --autostart`。安装器记录当前源码目录，不要移动或删除该目录；升级应解压到新目录后运行新安装器。

Linux 本版是 X11 独立桌面预览，**不支持 Linux 自动跟随或只有原生 Wayland 的悬浮模式**。XWayland 强制 X11 后端作为实验范围单独验证，当前没有 Linux 桌面实机验收。没有 `DISPLAY`、共享库或沙箱条件时先解决预检错误。

```sh
node scripts/control.mjs stop
node scripts/control.mjs restart
node scripts/rollback-linux.mjs --receipt "本次回执路径"
node scripts/uninstall-linux.mjs --receipt "本次回执路径"
```

回滚恢复程序引用/启动配置；卸载移除本安装拥有的启动项，个人数据保留。独立桌面不要求先注册聊天插件，技能/MCP 调用另需相应插件注册。完整范围见 [Linux 说明](docs/LINUX-PREVIEW.md)。

## 10. 升级、停用与回滚

### 升级

完整解压新包，使用新目录的完整安装入口；不要只替换某个 JS 文件。安装器保存旧程序和本次私有回执，保留设置、素材和账本。升级后同时核对版本和构建标识，并新建聊天加载新技能/MCP。

Linux/Mac 的安装会引用源码目录，升级到新目录后不要提前删除旧目录。个人数据和公开代码包应分开保存。

### 隐藏、停用与退出

临时隐藏用快捷键或托盘，恢复也用托盘/`open`。Windows **`停用自动跟随.cmd`** 停用自动启动，**`停止挂件服务.cmd`** 停止当前服务；Mac 对应 `.command`；Linux 使用 `stop` 或按回执卸载。

主动退出或隐藏会被尊重，不应无条件反复拉起。挂件退出不改变 Codex 请求，亦不撤销服务端消费。

### Windows 回滚

每位接收者安装时生成自己的 `installation.json` 和 `recovery-scripts/rollback-package.ps1`。公开包不含维护者的私人回执，不能用别人的回执或按日期猜备份。

只撤销最近一次安装，可先在插件目录预检：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\rollback-package.ps1 -CheckOnly
```

确认恢复目标后，去掉 `-CheckOnly`，或双击 **`回滚本次安装.cmd`**。撤销特定一次安装时，明确使用那次回执；下面路径是占位示例：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "C:\path\to\backup\recovery-scripts\rollback-package.ps1" -Receipt "C:\path\to\backup\installation.json" -CheckOnly
```

检查安装时间、目标、`previousVersion` 和备份 `plugin/package.json` 的 `codexBuild`。前后都可能是 `0.4.1`，不能仅看版本号。恢复目标正确后使用相同脚本/回执去掉 `-CheckOnly` 执行，再运行 `status`。

回滚恢复旧代码和启动配置，默认保留回滚时最新设置、素材和账本。共享气泡会先生成兼容导出保留新增内容。没有有效回执时不猜备份；不通过删除账本、重算旧金额或覆盖全部个人数据“回滚”。旧程序可能不理解新设置，恢复后仍应核对实际来源。

## 11. 常见问题

| 现象 | 排查方法 |
| --- | --- |
| 安装找不到 Node/npm/插件 CLI | 检查 Node24+含 npm，重新打开终端；更新 Codex或用 `-CodexCli` 指定支持插件的 CLI，先预检。 |
| 安装提示构建不一致 | 保留错误和本次回执，检查是否仍运行另一旧目录；不要把复制成功当安装完成。 |
| 挂件没有出现 | 打开 Codex，检查主动暂停/隐藏状态、托盘恢复、快捷键注册和位置；必要时 `reset-position`，不要先删除个人数据。 |
| 窗口静止时仍闪动 | 核对本构建；记录尺寸、DPI、显示器和触发步骤。真实区域故障仍会保护性隐藏，本版不承诺全部显卡合成问题根治。 |
| 白屏/持续遮挡 | 从托盘隐藏或退出挂件，观察底层是否恢复；反馈脱敏构建和 `surfaceGuard` 字段，不上传整个诊断目录。 |
| `surfaceGuard.verified` 持续为 false | 确认 Codex可见且未手动隐藏，尝试一次恢复；记录 `failure`/`attempts`/`revocations`，不要关闭原生保护。 |
| 快捷键不能保存/启动未注册 | 换未占用组合、查看错误，或禁用后用托盘；原设置会保留。 |
| 连接字段看起来为空 | 规则默认隐藏，明确编辑时点“载入规则”；留空通常保留，恢复默认才清除。 |
| 401/403 | 核对变量是否进入挂件进程、连接来源与权限；推理可用不保证余额可用，不用普通 key 盲试管理接口。 |
| 429/网络失败/5xx | 等待退避，检查服务状态；重复点击不能绕过限流，失败金额不是零。 |
| 返回 HTML/字段未知 | 可能填了网页而非 JSON API，或协议未支持；按服务文档配置，或选择“不查询余额”。 |
| 巨大余额/单位不符 | 核对 raw quota、币种、系数及不限额契约，不能按大小猜或靠显示汇率掩盖错误。 |
| 有订阅却没 API 余额 | 切换 Codex 订阅；两者独立，不把 OAuth 令牌填成 API key。 |
| 订阅显示待更新 | 旧快照等待日志更新，不等于订阅到期；手动刷新不会伪造新时间。 |
| 没有本轮消费提示 | 打开“每轮消耗提示”，确认本机监测开启及主轮确已终止；历史/恢复记录保持静默。多个同时结束的独立聊天可能受单槽限制。 |
| 本轮金额未知但有 token | 没有完整价格或逐请求账单、记录不完整；这是允许状态，不是免费。查看“期间账户新增消耗”时仍不能当精确本轮账单。 |
| 固定钱包和本轮账本不同 | 固定余额显示与会话来源已隔离；没匹配会话余额连接时只记 token，行为符合设计。 |
| 连点不是每下都有鸭叫 | 极密声音合并但点击/动画处理；慢点、连点、长按和任务音分别测试，不应排队补播。 |
| 工坊导入失败 | 确认是支持的 JSON、素材格式与大小合法；插件 ZIP 不能作为工坊包导入。 |

## 12. 本版修复、开发历程与验证

| Issue/工作 | 本版处理与边界 |
| --- | --- |
| [#13 点击音效](https://github.com/Yang-huai406/Codex-Whale-Public/issues/13) | 可选最短播放、0ms 默认和 8ms 过渡保留用户自定义；真实设备听感仍由用户测试。 |
| [#14 订阅气泡](https://github.com/Yang-huai406/Codex-Whale-Public/issues/14) | 订阅使用可编辑气泡，额度首屏独立，后续内容/模块库与 API 共用。 |
| [#15 长日志漏额度](https://github.com/Yang-huai406/Codex-Whale-Public/issues/15) | 额度独立尾读预算，刷新重新扫描，额度与 token 完整性分别标记。 |
| [#20 高 DPI](https://github.com/Yang-huai406/Codex-Whale-Public/issues/20) | 修正像素取整误拒绝和视口校验；实际175%设备仍待对应验收。 |
| [#21 Linux](https://github.com/Yang-huai406/Codex-Whale-Public/issues/21) | X11 独立桌面预览，XWayland 实验；原生 Wayland与自动跟随未实现。 |
| [#28 快捷键](https://github.com/Yang-huai406/Codex-Whale-Public/issues/28) | 可编辑/禁用/恢复默认，注册与保存失败保留旧设置，真实 Windows 注册检查通过。 |
| [PR #19 刷新](https://github.com/Yang-huai406/Codex-Whale-Public/pull/19)、[PR #30 查询](https://github.com/Yang-huai406/Codex-Whale-Public/pull/30)、[PR #32 来源隔离](https://github.com/Yang-huai406/Codex-Whale-Public/pull/32) | 本地实现相应修复，不代表这些 PR 已合并。 |
| 偶发闪动/整轮提示 | 修正无真实尺寸变化时的误隐藏；普通和 Ultra 主轮统一提示，子代理晚到仅修订。 |

退款与跨日边界 [#1](https://github.com/Yang-huai406/Codex-Whale-Public/issues/1)/[#7](https://github.com/Yang-huai406/Codex-Whale-Public/issues/7) 保留；[#24 Mac 调度中心](https://github.com/Yang-huai406/Codex-Whale-Public/issues/24) 未修复。部分验收/调查 issue 曾由维护者以 `not_planned` 关闭，这不等于硬件验收完成或缺陷已根治。GitHub issue/PR 的实时状态与本包实现范围分别列在[状态表](docs/ISSUE-STATUS-0.4.1.md)。

已验证功能基线包含 724 项自动测试、12 项发行隐私门禁、4 个实际 Electron 气泡场景，以及 Windows 原生区域与快捷键检查。构建标识/文档与最终成品的本轮复核另见 [测试说明](docs/TESTING-0.4.1.md) 和成品 `verification-report.json`；不要把历史测试数相加成新一轮结果。

[开发历程](docs/DEVELOPMENT-0.4.1.md) · [本版 issue 对应](docs/ISSUE-STATUS-0.4.1.md) · [已知问题](docs/KNOWN-ISSUES-0.4.1.md) · [本版发行说明](RELEASE_NOTES.md) · [正式发布材料](docs/GITHUB-RELEASE-0.4.1.md)

## 13. 隐私、本地数据与来源

默认个人数据目录是 `~/.codex/whale-widget`。`CODEX_HOME` 指定 Codex 根目录，`WHALE_HOME` 可单独指定鲸鱼数据位置；安装、启动、检查和回滚应使用同一位置。个人设置、素材、账本、运行令牌及回执不属于公开插件包。

余额查询只向明确配置的服务发送必要认证，自动探测限制来源与路径；本机订阅/token 观察不新增登录流程，不向余额接口发送聊天内容。真实密钥不应粘贴到公开 issue或工坊包。公开反馈仅提供脱敏版本/构建、系统、步骤和错误类别。

本包清理范围见 [隐私说明](docs/PRIVACY-0.4.1.md)：公开安装/源码包排除个人配置、凭据、账本、原始会话、日志、截图录屏、安装回执、运行时缓存和 Git 历史；代码、文档与分发素材元数据另作检查。清理公开材料不会删除接收者的数据或维护者的本地备份。不要把开发工作区和 `.git` 整体上传替代净化源码包。

当前维护者：[Yang-huai406](https://github.com/Yang-huai406)。原作者与[上游项目](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget)所有者：[MeteorNOX](https://github.com/MeteorNOX)。持续保留 [1llysviel](https://github.com/1llysviel) 的[macOS PR #128](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/pull/128) 实现与署名。上游 issue 编号链接上游原条目，不改写成新仓库同号 issue。

代码与文档沿用 [MIT 许可](LICENSE)，图片、动图和音效仍按其来源分发条款，不因代码许可扩大素材权利。参见 [来源记录](PROVENANCE.md)、[第三方声明](THIRD_PARTY_NOTICES.md)、[素材分发范围](docs/MATERIALS-PERMISSION.md) 和 [历史净化记录](docs/SANITIZATION.md)。
