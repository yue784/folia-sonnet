# NOTICE — 独立发行版修改声明

> 适用分支：`release/0.8.2-independent` · 版本 0.8.2 · 维护者 [yue784](https://github.com/yue784)

## 1. 上游与授权

本仓库是 **Folia Sonnet / Folia Major** 的衍生作品，采用与上游相同的 **GNU Affero General Public License v3.0（AGPL-3.0）** 发布。

- 上游项目：[chthollyphile/folia-major](https://github.com/chthollyphile/folia-major) — AGPL-3.0
- 社区安卓 fork：[Folia-CE/folia-sonnet](https://github.com/Folia-CE/folia-sonnet) — AGPL-3.0
- 中间 fork：[furry-maimai-fork/folia-sonnet](https://github.com/furry-maimai-fork/folia-sonnet) — AGPL-3.0
- 本独立发行版：[yue784/folia-sonnet](https://github.com/yue784/folia-sonnet)（分支 `release/0.8.2-independent`）

原始版权归上游作者及各位贡献者所有；仓库根目录的 `LICENSE` 为上游原文，未作修改。本文件依据 AGPL-3.0 第 5 节，对本衍生版本的修改作出显著声明。

## 2. 修改声明

以下修改由 GitHub 用户 **yue784** 于 **2026-11-29** 完成，作者与提交者署名均为 `yue784 <351007050+yue784@users.noreply.github.com>`：

| 提交 | 内容 | 涉及文件 |
|---|---|---|
| `0fc8064fe` | D-1 歌词偏移双写修复：作废旧估计器记录时，一并清掉 store 中残存的生效偏移；用户手改的值不覆盖。补回归测试 | `src/components/app/playback/useAutoLyricCalibration.ts`、`test/unit/playback/autoLyricCalibration.test.ts`、`test/unit/playback/lyricReadHead.test.ts`、`test/unit/onlineMusic/feiniuSingleRegistration.test.ts` |
| `0fc8064fe` | 松散解耦日志抓取架构：consoleLogBuffer 单 sink → 多 sink；新增 Web transport 与 Native 落盘插件；入口注册 | `src/utils/consoleLogBuffer.ts`、`src/services/debug/debugModule.ts`、`src/services/logging/nativeLogTransport.ts`（新增）、`FoliaLogPlugin.kt`（新增）、`MainActivity.kt`、`src/index.tsx` |
| `0fc8064fe` / `d9ef92166` | 构建工具链升级以适配 compileSdk 37：AGP 8.13 → 9.1.1、Gradle 8.14.3 → 9.3.1，并完成 AGP 9 的 Kotlin / Proguard 迁移 | `android/build.gradle`、`android/gradle/wrapper/gradle-wrapper.properties`、`android/app/build.gradle` |
| `d9ef92166` | 版本对齐 0.8.2（versionCode 8020000） | `package.json` |
| 本文件 | 新增独立发行版合规声明与汇总计划书 | `NOTICE.md`、`README.md`、`docs/独立发行与功能移植计划书.md` |

### 明确未做的事

- 未把桌面端 0.8.2 的新功能代码合并进 Web 包（按「先出包、功能分批移植」的决策）。
- 未修改上游版权声明、`LICENSE` 文本或第三方协议头。
- 未将签名 keystore / `keystore.properties` 提交入库（已由 `.gitignore` 排除）。

## 3. 源码获取与再分发

完整源码（含上述修改）发布于：<https://github.com/yue784/folia-sonnet/tree/release/0.8.2-independent>

任何再分发本衍生作品的行为，都必须遵守 AGPL-3.0：保持同协议开源、保留本声明与上游版权、提供对应源码。若通过网络向用户提供交互服务，还需遵守 AGPL-3.0 第 13 节提供源码。

## 4. 商标与立场

"Folia" 名称沿用上游项目。本独立发行版由 yue784 维护，不代表上游作者的立场或背书。
