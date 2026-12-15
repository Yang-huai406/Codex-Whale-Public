# Codex-v0.4.1 GitHub 发布材料

维护者已明确确认向 `Yang-huai406/Codex-Whale-Public` 正式上传 Codex-v0.4.1，并关闭本版已经解决的 Issue。以下是本轮获准的发布范围；历史版本的授权、标签和测试数字不作为当前操作依据。实际远端完成状态以发布后的核验结果为准。

## 正式发布标识

| 项目 | 值 |
| --- | --- |
| 仓库 | [Yang-huai406/Codex-Whale-Public](https://github.com/Yang-huai406/Codex-Whale-Public) |
| Release 标题 | `Codex-v0.4.1` |
| 发行标签 | `codex-v0.4.1` |
| 内部版本 | `0.4.1` |
| 构建标识 | `release-candidate-041-20261215` |
| 安装包 / 源码包 | `Codex-v0.4.1.zip` / `Codex-v0.4.1-source.zip` |
| 当前状态 | 正式上传已获确认；标签、附件及发布时间以远端核验为准 |

## 准备好的材料

- [README](../README.md)：产品功能、安装、余额连接、日常使用、升级、回滚和故障排查。
- [RELEASE_NOTES](../RELEASE_NOTES.md)：本版发行正文和历史说明。
- [开发历程](DEVELOPMENT-0.4.1.md)、[issue 对应](ISSUE-STATUS-0.4.1.md)、[已知问题](KNOWN-ISSUES-0.4.1.md)。
- [隐私范围](PRIVACY-0.4.1.md)、[测试说明](TESTING-0.4.1.md)、许可与来源文件。
- 安装包、源码包、各自 SHA-256、`SHA256SUMS.txt`、`release-manifest.json` 和本次 `verification-report.json`。
- 单独的 GitHub 材料包，包含发行正文、上述说明、上传清单和验证摘要；它不是安装包。

安装包不含测试集，源码包包含开发测试；两者都不包含个人配置、账本、聊天、日志、截图录屏、私有安装回执、Electron 下载缓存或 `.git`。公开包中的维护者、上游和贡献者署名属于应保留的公开来源信息。

## 本地重建

在源码根目录使用 Python 3.10+ 和 Node.js 24+：

```powershell
node scripts/check-package.mjs
node --test tests/*.test.mjs
python -B tests/release-privacy-test.py
python -B scripts/build-release.py --release-tag codex-v0.4.1 --publication-ready
```

构建器记录正式标签并生成本地制品，不创建 Git 标签或上传。`--publication-ready` 记录本轮已取得的正式发布授权；清单里的 `published: false` 只表示构建时尚未上传，不替代随后实际远端核验。

本次包若在维护者测试后修改，应重新生成制品与哈希，重新核对所测文件；不要仅重命名旧 ZIP 或沿用旧版校验值。

## 本轮获准的发布顺序

本轮只发布 Codex-v0.4.1；不覆盖旧标签、Release 或附件，不批量关闭部分覆盖的 Issue。

1. 正式上传确认已取得，读取最新公开 `main`、协作要求、标签及 Release 状态。
2. 在公开仓库最新 `main` 上整理正常提交或 PR，保留已有历史和来源。使用净化源码内容；不要把本地开发/回滚目录或旧工作目录的全部 Git 历史直接推入仓库。
3. 核对最终提交对应的包、版本、哈希和人工测试结果；同名标签存在时核对，不覆盖或移动。
4. 创建精确标签 `codex-v0.4.1`，用本版发行正文建立独立 Release，并上传清单中的附件；本版作为正式版发布，Latest 设置及实际状态在上传后核验。
5. 核验标签指向、Release、附件下载和哈希；只有实际完成后才记录发布时间和 URL。随后以 `completed` 关闭 #13、#14、#15、#28，逐条提供实现、验证和限制说明。#1、#7、#20、#21、#24 保留未完成的统计、设备或平台问题，未合并 PR 不改称已合并。

保留原作者 [MeteorNOX](https://github.com/MeteorNOX)、当前维护者 [Yang-huai406](https://github.com/Yang-huai406) 及 [1llysviel 的上游 macOS PR #128](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/pull/128)。参考的未合并 PR 和部分实现不能写成已经合并。
