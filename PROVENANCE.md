# 当前净化副本的来源范围

当前正式版本为 **Codex-v0.4.1**，发行标签为 `codex-v0.4.1`，维护者已确认正式上传；实际远端发布记录以[本版 Release](https://github.com/Yang-huai406/Codex-Whale-Public/releases/tag/codex-v0.4.1)为准。开发历程见 [本版记录](docs/DEVELOPMENT-0.4.1.md)，整轮用量提示、共享气泡与 Linux X11 预览继续保留。下文 fixixed/fixed 标签及迁移数字是历史来源记录，不作为当前远端发行状态的证明。

原始提交与附件已在私有档案保留。本副本保持作者、日期和开发过程，相关SHA、标签目标与5个原附件字节因元数据清理改变；详见 [净化记录](docs/SANITIZATION.md)。下文的原样迁移描述属于此前档案阶段。媒体分发范围已按提供者回复与维护者确认记录于 [素材分发说明](docs/MATERIALS-PERMISSION.md)。允许 For-Codex 随仓库、安装包与历史版本继续分发提供者有权授权的素材；保留来源署名、可清元数据、不声明为适配者原创、不授予再许可、按 as-is 提供不作担保，收到权利主张时替换或移除。四个 MP3 按维护者确认继续保留。

# 来源、改编范围与许可

本项目将 MeteorNOX 的 dsh-whale-widget 0.3.0-beta 从 DSH Web 挂件适配为 Codex 桌面伴随挂件，插件名称为 api-balance-whale。

## 本次范围和协作关系

- 历史本地构建：**Codex-v0.4(fixixed)**，内部版本 `0.4.1`，构建 `surface-audio-fix-20261007`，基于历史 `codex-v0.4.0(fixed)` 适配线。其名称保留作为开发来源记录，不据此认定同名远端 Release 当前存在；完整历史记录见[发行历史](https://github.com/Yang-huai406/Codex-Whale-Public/blob/main/docs/RELEASE-HISTORY.md)。Windows 已进行回归验证；macOS 保留兼容代码，仍需实机验证。没有独立网页，不修改或注入 Codex 安装文件。
- 原项目作者及上游仓库所有者：[@MeteorNOX](https://github.com/MeteorNOX)，原版权与来源声明继续保留。
- 当前独立仓库：[Yang-huai406/Codex-Whale-Public](https://github.com/Yang-huai406/Codex-Whale-Public)，已于 2026-10-05 经维护者授权公开，默认开发分支 `main`；仓库所有者及 Codex 适配维护者为 [@Yang-huai406](https://github.com/Yang-huai406)。这不改变原上游仓库的所有权。
- 历史 0.2.4/macOS 成果见 [原始提交](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/tree/8de181abf5593247f32d57995567dd9f4063e049)。历史归档名称 `archive/for-codex-0.2.4` 仅用于来源追溯，不是当前发布版的安装入口；v0.3 系列整合了 PR #128 的兼容路径。
- 感谢 [@1llysviel](https://github.com/1llysviel) 的 [macOS PR #128](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/pull/128)。本次不会把其工作改称为新原创。

## 保留与改造

保留原框架的角色、图片、动图、音效和主要交互。适配层提供 Electron 透明工具窗口、Windows 原生跟随、GUI 启动器、本地 IPC、当前 API 余额/用量、汇率、账本、恢复日志及安装回滚。

当前版本包含主轮结束后统一提示、主子任务用量归属、固定钱包与会话来源隔离、快捷键设置、原生显示稳定性、额度窗口刷新、音频资源释放与共享气泡等修复。详情见 [README](README.md)、[变更记录](CHANGELOG.md) 和 [本版已知问题](docs/KNOWN-ISSUES-0.4.1.md)。

## 许可边界

| 范围 | 许可与分发方式 |
| --- | --- |
| 代码和文档 | MIT，保留 [LICENSE](LICENSE) 中的上游版权 |
| assets 中的图片、动图、音频 | 按上游条款 as-is 随挂件分发；本仓库不授予再许可，不声明为本次原创，不因代码 MIT 而扩大素材权利 |
| vendor/smol-toml | BSD-3-Clause，保留原包许可证 |
| Electron 与 Chromium | 安装时另外下载，保留其自带许可证和第三方声明 |

见 [第三方声明](THIRD_PARTY_NOTICES.md)。发布包不包含聊天截图和历史测试截图；其中角色素材仍遵循上述素材边界。

## 隐私和历史

公开打包规则排除个人密钥、账号、账本、运行日志、真实账户截图、缓存和本机备份。完整旧实现可通过 Git 历史追溯。历史 For-Codex 发行源于 MeteorNOX 所有的原仓库；迁移后由 Yang-huai406 在独立仓库维护。原档案阶段的7个Codex Release、38个原附件与9个标签保留开发过程；净化候选中5个原附件因图片清理和校验更新改变，另有14个核验文件。四个MP3没有删除或替换。GitHub 新建 Release 的账号与发布时间不能回填，须与这些原始记录区分。原始提交和作者信息保留，不改写原仓库历史，不覆盖旧发布或历史附件；新版本的 Latest 状态以本轮正式发布设置和远端核验为准。平台验证边界见已知问题文档。

如果认为某个素材侵犯权利，请通过[本仓库 Issues](https://github.com/Yang-huai406/Codex-Whale-Public/issues)说明文件名和依据；核实后由维护者处理。安全问题按 [SECURITY.md](SECURITY.md) 私下报告，不提交凭据或完整日志。
