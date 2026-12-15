# Codex-v0.4.1 Issue 与反馈对照

适用包名 `Codex-v0.4.1`，发行标签 `codex-v0.4.1`，本地构建 `release-candidate-041-20261215`。本文件记录本版正式发布的修复范围与验证边界。维护者已确认正式上传及关闭解决事项；实际 Issue 状态与合并记录以 GitHub 为准。

以下远端状态是 2026-12-15 正式发布前的只读核查快照：当前维护仓库 [Yang-huai406/Codex-Whale-Public](https://github.com/Yang-huai406/Codex-Whale-Public) 有 9 个 open Issue、13 个 open/未合并 PR。远端状态可能继续变化；下表明确区分当前实现与远端状态。上游同号讨论不属于这个仓库，下文单独注明来源。

## 本版包含的修复与部分覆盖

| 当前仓库条目 | 本版处理 | 验证边界与远端状态 |
| --- | --- | --- |
| [#13 点击音效](https://github.com/Yang-huai406/Codex-Whale-Public/issues/13) | 提供可保存的按下最短播放时间、试听和取消清理；默认 0ms、8ms 过渡，保留用户主动保存的 0–600ms 值；迟到声音不补播 | 所列设置和生命周期已实现。没有采用旧补丁的 180ms/30ms 默认方案；设备听感仍需测试。Issue 仍 open |
| [#14 订阅气泡和编辑器](https://github.com/Yang-huai406/Codex-Whale-Public/issues/14) | 订阅复用 API 风格椭圆气泡和内容编辑器；API/订阅额度首屏分别保留，后续序列与模块库共享；保存版本保护旧草稿与模式切换 | 所列 Codex 行为已实现，有隔离 Electron 验证；真实订阅账号仍待验收。Issue 仍 open |
| [#15 长日志漏额度](https://github.com/Yang-huai406/Codex-Whale-Public/issues/15) | 额度快照和历史 token 分开预算，适应性尾读保留登录、来源与 fork 历史边界；未扫描完整明确标记 | 已修正原扫描预算缺陷；有界扫描仍可能不完整，未读到的数据不报成确定的零。Issue 仍 open |
| [#20 175% 缩放不显示](https://github.com/Yang-huai406/Codex-Whale-Public/issues/20) | 原生尺寸校验使用 DIP/像素量化容差，保持完整区域并集检查；逻辑视口与原生校验版本分开 | 误拒绝机制已修正；本机原生为 96 DPI，175% 有自动矩阵，原报告设备与混合 DPI 仍待实测。Issue 仍 open |
| [#21 Linux 支持](https://github.com/Yang-huai406/Codex-Whale-Public/issues/21) | 提供 Linux 安装、手动启动、停止/重启/状态、X11 区域裁剪、独立桌面和可选 XDG autostart | **部分覆盖：X11 预览。** Linux 真机未验收；XWayland 实验，原生 Wayland 和 Linux 自动跟随未实现。Issue 仍 open |
| [#28 显示/隐藏快捷键不能配置](https://github.com/Yang-huai406/Codex-Whale-Public/issues/28) | 独立设置入口可编辑、禁用和恢复默认；换绑冲突/保存失败保留旧键；启动时冲突保留已保存配置；关闭子框保持父设置焦点 | 所列缺口已实现，真实 Electron 注册/禁用/保存通过。其它系统快捷键是否可注册仍由系统决定。Issue 仍 open |

上述“已实现”是本版代码状态。正式发布后将以 `completed` 关闭 #13、#14、#15、#28，并在各条说明修复和验证范围；#20、#21 保留其尚未完成的设备/平台验收。上表的 open 值是发布前快照，不声称关闭已经执行。实际状态见各条链接。

## 仍存在或因验收条件关闭的条目

| 当前仓库条目 | 当前情况 | 远端状态 |
| --- | --- | --- |
| [#1 退款净支出](https://github.com/Yang-huai406/Codex-Whale-Public/issues/1) | 只累加已观测正向消费；余额回升/累计回退不冲减旧累计。可靠净支出需要可信流水，不能猜测退款和充值 | open；未实现退款净额 |
| [#7 跨日账本](https://github.com/Yang-huai406/Codex-Whale-Public/issues/7) | 跨午夜保留计量基线，间隔消耗归入再次观测日；中断期间每天的精确拆分、补录和账单导入未提供 | open；边界仍保留 |
| [#24 macOS Mission Control](https://github.com/Yang-huai406/Codex-Whale-Public/issues/24) | 独立挂件窗口仍可能在调度中心单独排列，不能保证与 Codex 作为一个应用窗口合并缩放 | open；本版未解决 |
| [#2 真实订阅账户验收](https://github.com/Yang-huai406/Codex-Whale-Public/issues/2) | 有额度解析和隔离界面验证，未完成真实账号完整切换链路 | closed / not_planned；因验收条件和维护决定关闭，**不是已通过真实账号验收** |
| [#3 macOS 安装/注册/回滚验收](https://github.com/Yang-huai406/Codex-Whale-Public/issues/3) | 平台脚本与 PR #128 分支保留，本轮没有 Mac 实机验收 | closed / not_planned；不是全平台修复完成 |
| [#4 多屏/DPI/长期显示验收](https://github.com/Yang-huai406/Codex-Whale-Public/issues/4) | 已有原生区域与平移修复、本机检查和 DPI 量化矩阵；其它设备及长期观察仍需测试 | closed / not_planned；未声称全部环境零故障 |
| [#5 干净安装/公开下载验收](https://github.com/Yang-huai406/Codex-Whale-Public/issues/5) | 本地归档、解压、安装条件和一致性可验证；本版公开附件需在正式上传后下载并核验；本地预检不等于公开下载验收 | closed / not_planned；本轮包的实际检查见随包报告 |
| [#6 真实余额服务验收](https://github.com/Yang-huai406/Codex-Whale-Public/issues/6) | 有协议来源、契约和模拟验证，不是全部服务、认证、币种与单位都已实测 | closed / not_planned；站点兼容边界仍保留 |
| [#8 Mac 音频睡眠/唤醒](https://github.com/Yang-huai406/Codex-Whale-Public/issues/8) | 音频上下文有生命周期管理，未完成 Mac 硬件睡眠断言 | closed / not_planned；不是实机通过 |
| [#9 故障音频设备吞首音](https://github.com/Yang-huai406/Codex-Whale-Public/issues/9) | 原故障最小复现未确认；没有为了推测根因加入前导唤醒声 | closed / not_planned；故障设备仍需复现 |
| [#10 双重音效](https://github.com/Yang-huai406/Codex-Whale-Public/issues/10) | 保留单实例、事件去重和音频通道管理；原报告根因没有在当前版确定复现 | closed / not_planned；不等于所有双响原因已根治 |

这 8 个 `not_planned` 条目在先前维护轮次逐条写明验收/复现边界后关闭，本次仅核查，未再次评论、修改或关闭。未来取得对应账号、硬件或最小复现后可重新跟踪。

## 已完成的历史公开前处理

| 当前仓库条目 | 已完成处理 | 范围 |
| --- | --- | --- |
| [#11 图片 XMP 与外部标识](https://github.com/Yang-huai406/Codex-Whale-Public/issues/11) | 历史图片非渲染元数据净化与独立核验 | closed / completed；不改变画面，不抹掉许可与合法署名；本轮新包仍需重新扫描 |
| [#12 媒体来源和分发依据](https://github.com/Yang-huai406/Codex-Whale-Public/issues/12) | 补齐提供者说明和维护者分发决定 | closed / completed；媒体按既有 as-is 范围提供，不把代码 MIT 扩大到全部素材权利 |

具体来源见 [素材分发说明](MATERIALS-PERMISSION.md)、[净化记录](SANITIZATION.md) 与 [第三方声明](../THIRD_PARTY_NOTICES.md)。

## 本版新增、没有独立 Issue 编号的反馈

| 反馈 | 当前处理 | 尚需注意 |
| --- | --- | --- |
| 普通模式也在对话中途不断弹出消费记录 | 停止余额轮询直接发账户消费气泡；普通/Ultra 都在主轮终止后统一提示 | 实时余额/每日账本仍更新，服务端扣费时机不受挂件控制 |
| Ultra 子任务分散提示或归属不完整 | 使用主线程+主轮组合标识、父链与原始时间窗；结束前强制发现文件并追赶扫描；等待已知子任务最多 3 秒 | 不明归属或未完成记录保持部分/未知，迟到只静默修订；不承诺任意外部代理都有可用血缘 |
| 静止时整个挂件短暂闪动 | 区分逻辑尺寸、原生像素取整和校验版本，同轮发布原生采样，保持完整区域证明 | 所列误判机制修正；不能据此称所有 GPU/多屏/长期偶发闪动已根治 |
| 快捷键子设置关闭后父窗口焦点失效 | 由既有输入层统一持有焦点，子设置不直接关闭父窗口键盘接收 | 真实 Electron 嵌套设置与最终关闭检查通过 |
| 安装同为 0.4.1 时误认旧进程为新版本 | 同时验证内部版本、build、渲染就绪与 Windows 原生区域 | 主动暂停、宿主关闭和加载瞬间需按状态判断 |

## PR 对应关系

截至核查时，下表 13 个 PR 均 open 且没有合并记录。实现了同类功能不等于合并该 PR，本版也没有操作这些远端条目。

| PR | 本版关系 |
| --- | --- |
| [#16 订阅可编辑气泡](https://github.com/Yang-huai406/Codex-Whale-Public/pull/16) | 同类需求已由当前订阅/共享气泡实现覆盖，不将 PR 状态改写为 merged |
| [#17 音效最短时间](https://github.com/Yang-huai406/Codex-Whale-Public/pull/17) | 有可配置能力，但未采用该补丁的默认时间与过渡方案 |
| [#18 macOS 跟随与 Spaces](https://github.com/Yang-huai406/Codex-Whale-Public/pull/18) | 暂未整体集成；私有接口、动画有效期、多显示器和全屏需要 Mac 实机验收 |
| [#19 订阅刷新](https://github.com/Yang-huai406/Codex-Whale-Public/pull/19) | 保留 DenseFLoe 来源，适配后端强制刷新和状态提示，补充共享状态/并发刷新；未整体覆盖旧 UI，未合并远端 PR |
| [#22 高 DPI 手型指针](https://github.com/Yang-huai406/Codex-Whale-Public/pull/22) | 本版不把该独立指针改动列为新增已修复；仍需其专门适用性和设备验收 |
| [#23 move 指针](https://github.com/Yang-huai406/Codex-Whale-Public/pull/23) | 未整体合入，不把现有光标/输入修复等同于采用该方案 |
| [#25 macOS 坐标与扩窗闪影](https://github.com/Yang-huai406/Codex-Whale-Public/pull/25) | 未整体合入；Mac 原生坐标和扩窗仍待设备验收 |
| [#26 macOS 切屏与输入](https://github.com/Yang-huai406/Codex-Whale-Public/pull/26) | 未整体合入；不能用 Windows 输入检查替代 Mac 切屏验收 |
| [#27 极短点击视觉反馈](https://github.com/Yang-huai406/Codex-Whale-Public/pull/27) | 未整体合入；独立视觉反馈不与 #13 音效设置混为同一修复 |
| [#29 macOS 注册/回滚/Mission Control](https://github.com/Yang-huai406/Codex-Whale-Public/pull/29) | 已有相关安装/回滚脚本不代表 PR 全部覆盖；Mission Control 仍保留 #24 限制 |
| [#30 Windows 查询](https://github.com/Yang-huai406/Codex-Whale-Public/pull/30) | 当前按轮查询当前会话并用原生 API 筛选候选，减少重复查询；筛选与非法 PID 检查通过，不保证每台机器同幅度 CPU 收益 |
| [#31 订阅低额度提示草稿](https://github.com/Yang-huai406/Codex-Whale-Public/pull/31) | 未整体采用，不将共享订阅气泡误记为新的低额度“求饭”通知能力 |
| [#32 固定余额与会话隔离](https://github.com/Yang-huai406/Codex-Whale-Public/pull/32) | 当前显示钱包和会话上下文分开；开始、恢复、取消修正和提示跟随会话来源；没有匹配连接时只记录 token，不借用固定钱包 |

## 上游累计问题的保留范围

以下来自原仓库，编号不可与当前仓库同号条目混用。它们是累计适配成果，不计为本版新增关闭数。

| 上游讨论 | 当前保留能力与边界 |
| --- | --- |
| [#181](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/issues/181) | 订阅 5 小时/每周窗口按来源和登录边界合并；真实账号链路仍需验收 |
| [#172](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/issues/172) / [#195](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/issues/195) | 气泡队列与场景生命周期、迟到回调和取消清理保留 |
| [#159](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/issues/159) | 双缓冲与椭圆安全区排版保留，任意素材组合仍需测试 |
| [#88](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/issues/88) / [#97](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/issues/97) | 保存失败可见、加载合并和顺序保存，不把坏文件当空配置覆盖 |
| [#163](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/issues/163) | 匿名账户/币种历史入口，不擅自合并或重算 |
| [#188](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/issues/188) | 隐藏/回退后继续按截止时间关闭，常驻提示保留常驻语义 |
| [#108](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/issues/108) | API/订阅后续内容及模块库现已共用；不宣称已实现任意多个命名台词池的全部行为 |
| [#121](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/issues/121) | 原生区域保护、可见性与恢复修复保留，所有驱动/长期消失原因未全面根治 |
| [#190](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/issues/190) | 已支持受限 POST JSON、头/参数和独立认证；复杂网页登录与所有服务未全覆盖 |
| [#177](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/issues/177) | 全局空白点击关闭主动不采用，见 [决定](OUTSIDE-CLICK-DECISION.md) |

退款、跨日、音频故障、平台和未提供功能的完整限制见 [已知问题](KNOWN-ISSUES-0.4.1.md)。测试执行范围见 [开发历程](DEVELOPMENT-0.4.1.md) 与随包验证报告，历史测试数量不叠加。
