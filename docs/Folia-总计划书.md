# Folia 总计划书（目标 × 现状 × 问题 × 路线）

> 版本：v1.2（阶段 1 门面落地 + 跨语言常量守底）· 日期：2026-12-01 · 维护者：[yue784](https://github.com/yue784)
> 适用分支：`main`（发布基线，= `release/0.8.2-independent` + 6 个解耦提交 + 阶段 1 门面提交）· 仓库：[yue784/folia-sonnet](https://github.com/yue784/folia-sonnet)
> 目标集（本次）：解耦 → 整合重复与清 bug/死代码 → 上游移植适配 → 模块化拆分 → 清冲突与 bug → UI 性能与负载榨干 → 架构优化/低代价替换 → 更优音轨拆分模型调研 → 量化优化与重复调用治理 → 模型替换。
> 本文件是**作战地图**，不是已执行记录。每一项都写明现状证据、做法、验证、回滚；**不跳真机验证，不自作主张发版**。

---

## 0. 一句话结论

项目底子比想象中好：日志已解耦、ORT 会话已复用、性能护栏已装齐、安卓分轨模型已比上游更轻更强。真正值得动手的是三件事——**把推理从"各消费者各跑一遍"改成"一次分离、多效果复用"**（负载根因）、**把 0.8.2 上游能力按 native env 薄适配层移植进来**（功能差距）、**把重复的 JS/Kotlin/上游三份实现与死代码收敛**（维护成本）。模型替换放最后，且必须过 SDR 复测 + 端侧耗时 + 许可证三关。

---

## 1. 现状基线（动手前必须承认的事实）

| 维度 | 现状 | 证据 |
|---|---|---|
| 出包 | `0.8.2` release APK 已生成并校验签名/版本/包名；本轮解耦后的验证包已出（190 MB，带 ONNX 模型） | `/sdcard/Download/DSH-Go/Folia-0.8.2-modular-test.apk` |
| 工具链 | AGP 9.1.1 + Gradle 9.3.1 + JDK21 + compileSdk 37 | `android/build.gradle` |
| 解耦 | 日志层已完成"单 sink → 多 sink"（`addConsoleLogSink`），Native 落盘插件已接 | `consoleLogBuffer.ts`、`FoliaLogPlugin.kt` |
| 分轨模型 | 安卓已用 **SCNet int8，13MB，MIT**，四轨；上游桌面端 htdemucs **91MB(wgsl)/108MB(onnx)** | `AutomixModels.kt:33-40`、`shared/modelManifest.json:44-52` |
| 拍点模型 | beat_this 安卓 83MB onnx / 桌面 41MB wgsl，MIT | 同上 |
| 会话复用 | `ScnetRunner.ensureLoaded` + `stemEngineReady` + `@Synchronized` 已避免重复加载；`@Synchronized` 防并发重入 | `ScnetRunner.kt:63-110`、`FoliaAutomixModelsPlugin.kt:600-623` |
| 已有减负 | 安装去重（`installing` Map）、静音跳过（`SILENT_RMS`）、分块（`blocks=1`）、让路（`separationYield`）、低内存总闸（`aiMemoryGate` + `inferenceEnabled`）、包络共用一次分离（`withEnvelopes`） | `nativeModels.ts:197-224`、`ScnetRunner.kt:203-209`、`aiMemoryGate.ts` |
| 性能护栏 | 限帧/DPR/后台零帧/MotionValue 剥离/PerfCheck/虚拟化/WebGL 降级已装 | `folia-sonnet-UI性能榨取方案.md` §1 |
| 已知债 | 80 文件死代码(1.1万行)、123 空 catch、14 跨语言重复常量、450 处融合边界注释、222 处上游冲突热点；dedicatus 基线仍有 3 条（D190×2、D306×1） | 审计报告、移植计划书 §1、`dev/dedicatus/baseline.json` |

> **重要判断**：用户担心的"重复调用模型导致负载过高"——session 层已不重复加载，但**跨消费者的分离结果复用层缺失**：智能动感鼓轨、伴奏/清唱、可视化可能各自触发同一首歌的分离。这是负载根因，见专题 B。

---

## 1.5 已完成（v1.1 解耦与模块化 / v1.2 阶段 1 门面）

| 项 | 结果 | 证据 |
|---|---|---|
| 依赖断环 | 循环依赖涉及文件 **35 → 0**：visualizer 全家桶（store → registry）、命令面板（registry ↔ rankCommands ↔ executeModeSurface） | `commandRegistry.ts`、`useVisualizerSettingsStore.ts`、`executeModeSurface.ts` |
| dedicatus 基线 | **45 → 3 条**，新问题 0 | `dev/dedicatus/baseline.json` |
| 平台插件注册 | 16 个文件的 `registerPlugin` 收敛到 **1 个注册点**（14 个插件名 + 代理缓存） | `src/platform/nativePlugins.ts`、`test/unit/contracts/nativePluginRegistry.test.ts` |
| 旧口袋访问 | `window.Capacitor.Plugins` 直连 **11 → 0**，改用 `nativePluginIfAvailable`（保留降级语义） | `nativePlugins.ts` 及各调用点 |
| 顺带修复 | 导出保存取插件可能恒为 null；lanCast 投送入口此前恒为哑（原生已注册，Web 侧没注册过） | commit `c0d11ef`、`9a28b87` |
| 提交 | 6 个提交，已在 `feat/modular-fixes`，并已并入 `main` | `git log main` |
| **推理门面（v1.2）** | 新增 `nativeSeparation` 门面：4 个推理入口（整曲分轨 / 鼓轨分块 / 混音鼓点 / 整曲包络）+ 可用性、取消、失败口径统一收口；三个消费者（`stemRun`、`drumHits`、`musicEnvelope`）不再直连 `nativeModels` | `src/services/automix/nativeSeparation.ts` |
| **跨消费者复用（v1.2）** | 混音鼓点频带与整曲包络按**地址单飞 + LRU(2)** 复用：同地址并发只跑一次，算完留在内存里给下一个画法；失败不留表（下一次照样重试） | 同上；`test/unit/automix/nativeSeparation.test.ts`（12 例） |
| **取消串杀修复（v1.2）** | 原生 `cancelAutomix` 是全局的。包络看门狗超时叫停时，会把同一时刻在跑的**混音鼓点分析**掐掉（鼓面从此不动，日志只有包络自己的 `no block for 120s`）。改为按类计数 + `cancelSeparation('stems' \| 'analyses')`：只有自己这一类在跑才下发 | 同上；12 例里含两条作用域用例 |
| **跨语言常量守底（v1.2）** | 边界常量已有 `drumBandEdgesParity`；本轮补上模型名（`beat_this` / `scnet`）、四轨名与顺序、`modelProgress` 事件名，读 Kotlin 源码与 TS 对账，单侧改动即红 | `test/unit/contracts/crossLanguageNames.test.ts`（4 例） |
| **签名字料核对（v1.2）** | `folia-release.jks` + `keystore.properties` 放入 `android/`（两文件均被 `android/.gitignore` 排除）；keytool 验过：别名 `folia`、SHA-256 `BC:10:0C:6E:…:50:DA`、有效期至 2056、store/key 口令可用（`-certreq` 出 CSR 成功） | `keytool -list -v` / `-certreq` |

**仍未做**（下一步候选）：

- service→store 注入（45 文件 / 82 处，native env 前置）。门面本身已不依赖 React，但 service 层直读仍在。
- 首屏 eager glob 的按需加载（环虽断，30 个 entry 仍被首屏拉起）。
- 阶段 2 的重复项 R1/R6 与死代码清理（14 个跨语言常量里的名字类已守底，数值类见 `drumBandEdgesParity`）。
- **本机出包**：Web 构建、`cap sync`、两份 ONNX 权重（83MB + 12.9MB，sha256 与 Kotlin `ENTRIES` 一致）都已就绪；`assembleRelease` 在 3.9GB / 2 核的开发沙箱里过不去 —— Gradle 需要 `-Xmx4096m`（见 `android/gradle.properties` 的注释），本机内存不够，编译到 dex 合并阶段就被 OOM 掉。**出包请在本地机器按附录 D 的命令跑**。

## 1.6 分支治理与合并现状（v1.1 新增）

| 分支 | 状态 | 处理 |
|---|---|---|
| `main` | 已快进到发布线 + 6 个解耦提交（`9a28b87`），旧头 `39789a7`（10-25，落后 1596 条） | 发布基线 |
| `release/0.8.2-independent` | 196 条：检查修复、LanCast、商籁、AI/在线音乐、AGP9、D-1 歌词 | 已并入 `main`，保留回滚点 |
| `feat/modular-fixes` | `release` + 6 条解耦 | 已并入 `main` |
| `dev` | 29 条：调音台/四轨/声场重做 + 播放稳定性 | **暂不合并**：与发布线试合并出现 23 个冲突，全部在音频 DSP/调音台/播放控制器；等重做完成后再合 |
| `feat/phigros-chart` | 17 条谱面功能，未验证 | 暂不并入 |
| 其余 `fix/*`、`perf/*`、`build/*`、`feature`、`harmony` | 历史分支 | 已被发布线覆盖或废弃，不再合并 |

合并原则：同一子系统两条线各改过时，先确认保留哪一版再合，**不把未验证或旧实现混进来**。

---

## 2. 目标—问题—路线对照

| # | 你的目标 | 对应问题 | 本计划阶段 | 依赖 |
|---|---|---|---|---|
| 1 | 先解耦 | Web/Native/推理消费者耦合 | 阶段 1 | 无 |
| 2 | 整合重复 + 清 bug/死代码 | R1-R7、80 死代码、123 空 catch、14 常量 | 阶段 2 | 1 |
| 3 | 上游移植适配 | 桌面 0.8.2 与安卓分叉 520 提交 | 阶段 3 | 1、2 |
| 4 | 模块化拆分 | 大文件/多职责、三份平台实现 | 阶段 4 | 2、3 |
| 5 | 清冲突和 bug | 融合坑、播放真机红线 | 阶段 5 | 3、4 |
| 6 | UI 性能与负载榨干 | DPR、上下文、静帧、透明合成 | 阶段 6 | 5 |
| 7 | 架构优化/低代价替换 | ORT 内存与启动、跨平台不统一 | 阶段 7 | 6 |
| 8 | 更优音轨拆分模型调研 | htdemucs/SCNet 之外的 SOTA | 阶段 8（**已完成调研**） | 7 |
| 9 | 量化优化 + 重复调用治理 | 每首歌 run 次数、跨消费者重复推理 | 阶段 9 | 8 |
| 10 | 模型替换 | 需先有量化基线 | 阶段 10 | 9 |

> 顺序按你的要求编排。**阶段 3 与阶段 2 有交叉**（移植自带重复清理），**阶段 10 必须在阶段 9 之后**——没有量化基线就无法证明替换收益。

---

## 3. 阶段详解

### 阶段 1 · 解耦（先立松耦合边界）

- **已做**：日志 sink 多播，插件/transport 三层分离；依赖图断环（35→0）、平台插件单一注册点、旧口袋访问清零（见 §1.5）。
- **已做（v1.2）**：`nativeSeparation` 门面落地 —— 消费者只声明"我要哪首歌的什么"，由门面决定复用还是新跑；混音鼓点与整曲包络同地址单飞 + LRU(2)，取消按类作用域下发（修掉跨消费者串杀）。四个入口：`requestStems` / `requestDrumStemBands` / `requestMixDrumBands` / `requestMusicEnvelopes`。
- **还要做**：音源侧沿用移植计划书的 `createSource(env)` + native env（阶段 3 一起落地）；service 直读 store（45 文件 / 82 处）分级收口 —— 门面已不依赖 React，但 service 层直读仍在，是 native env 的前置。
- **验证**：门面契约测试 12 例（单飞/命中/失败不缓存/LRU/作用域取消）+ `test/unit/analysis` 与 `test/unit/automix` 56 文件 719 例全绿；codemap:check 通过。
- **回滚**：门面为新增层，删除即回（消费者把 import 换回 `automix/nativeModels` 即可）。
- **风险**：低。不碰业务语义。

### 阶段 2 · 整合重复 + 清理 bug/死代码

- **重复项**（移植计划书 §8）：R1 Web MediaSession 空转（安卓禁用）、R2 歌词三份（原生为唯一真相）、R4 点赞多源、R6 四条歌词推送链路、R7 队列快照双写；R3 平台 API 三份（JS 16k + Kotlin 2.6k + 上游 core 19k）放阶段 4 之后。
- **死代码**：80 文件 / 1.1 万行，**逐项 IDE Find Usages 二次确认后删**，优先旧音源 provider（与阶段 3 一起处理）。
- **隐式失败**：123 处空 catch，**只给关键路径**（Cookie、登录、地址解析）加分分级日志——正好复用阶段 1 的日志设施。
- **跨语言常量**：14 个同名常量抽单一生成源。
- **验证**：typecheck + 全量单测；删文件前后包体/内存对比。
- **回滚**：逐文件独立提交。
- **风险**：中。死代码误删是主要风险，必须二次确认。

### 阶段 3 · 上游 0.8.2 移植适配（方案 D）

- **核心**：移植 Folium 2 契约层 + 做第三种 env：`nativeEnv`，`call` 映射到安卓桥 204 个方法；10 家音源 core/client 近乎原样跟随。
- **实测（v1.1 补充）**：整目录替换上游 v2.1 契约 → **76 个类型错**；只换纯类型三文件（`contract.ts` + `sources/contract.ts` + `mainContract.ts`）→ **19 个错**。卡点不在类型，而在宿主扩展点缺失：`sourceDeclarations`（整文件缺失）、`lyricSources` 的 `registerLyricSource*`、`coverUrl` 的 `registerCoverUrlRule`、`runtime/guard` 的 `foliumSourceMember`、theme override。结论：**阶段 3 拆成 3a 类型增量 / 3b sources 子系统**，并保留 fork 扩展（`ai` / `shuffle` / `envelopes`）。
- **试点**：netease 端到端为 **Go/No-Go 决策点**，跑不通退回端口层方案 C。
- **边界**：播放相关代码**不照搬上游**（真相在 Kotlin，见移植计划书 §7 十条护栏）。
- **验证**：`folium:check` + 每家真机登录/搜索/播放/歌词/歌单。
- **回滚**：env 层独立，feature flag 逐家开关。
- **风险**：高。这是最大工程，分批推进。

### 阶段 4 · 模块化拆分

- **做法**：只按已有边界拆（音源、播放、歌词、可视化、模组），不新建轮子、不引入新状态库；把阶段 2 收敛后的平台 API 出口固定为单一门面。
- **验证**：拆分前后行为一致（契约测试 + 真机冒烟）。
- **回滚**：每次只拆一个模块。
- **风险**：中。避免为拆而拆。

### 阶段 5 · 清理冲突和 bug

- **做法**：450 处融合注释提炼为 `docs/MERGE_NOTES.md` 检查清单；补防回归测试（读头单次触发、飞牛单注册、主题函数指向、kinetic 不叠背景）。
- **验证**：阶段 6 之前把移植计划书 §7.3 的 8 项播放真机红线整条重跑。
- **回滚**：测试可删；冲突修复逐条回滚。
- **风险**：中高。播放红线不可跳。

### 阶段 6 · UI 性能与负载榨干（允许范围内）

- **档 A（零成本）**：安卓新装默认夹 DPR 到安全档（**必须同时给歌词画布真实 DPR 通道**，否则文字变软）；确认 60 帧默认与后台零帧在 Activity 生命周期下真的触发。
- **档 B（小改造）**：PerfCheck 推荐落地为默认档；"减少透明合成"开关；高频 canvas 脏标记；R1 Web MediaSession 空转一并做。
- **档 C（架构级，仅 A+B 后仍不达标）**：多 WebGL 上下文预算管理器（前台活跃数上限），保留最后帧避免黑屏。
- **量化**：同一真机/同曲/同可视化，用项目自带 `perfCheck` 记录 CPU、fps、1% low、掉帧率；优化后重跑 8 项播放红线。
- **榨干的边界**：不加库、不把高频值搬回 React、不恢复被删的 DPR 设置行、不做 JS 高频轮询。
- **风险**：中。DPR 与歌词保护是硬约束。

### 阶段 7 · 架构优化 / 低代价替换评估

- **诚实结论**：**不存在真正"零代价"的语言/架构替换**。Kotlin 播放栈、ExoPlayer、React/TS 生态都不可换。
- **唯一接近的路径**：桌面端 0.8.2 已把模型统一到 **MNN + WGSL 双运行时**（`native/folia-mnn/`、`shared/modelManifest.json`）；安卓端仍在用 ORT。评估复用桌面端已验证的 **MNN 引擎**替换 ORT——权重需重导出、需 SDR 复测与真机耗时，**不是零代价，但是"低代价复用现成组件"**。
- **不依赖**：安卓 WebView 的 WebGPU/WGSL 支持不稳定，不作主路径。
- **验证**：MNN 与 ORT 在同一段音频上逐轨电平差（桌面端已有 0.0008dB 级先例）+ 峰值内存 + 冷启动。
- **风险**：中高。此项为评估，不强制落地。

### 阶段 8 · 更优音轨拆分模型调研（**本次已完成**）

详见专题 A。结论：**端侧性价比最优解仍是 SCNet 系（base 已用，large/XL 可评估），不要为 +1dB 引入 164MB+ 的 RoFormer**。

### 阶段 9 · 量化优化 + 重复调用治理

详见专题 B。核心：**加"跨消费者分离结果复用层"**，把同一首歌同一段的分离结果缓存并共享给所有消费者；先量化再动手。

### 阶段 10 · 模型替换（最后）

- **前置三关**：① SDR 在固定测试集不低于现模型；② 端侧单段耗时与峰值内存不劣化；③ 许可证可分发（MIT/Apache/BSD，CC-BY-NC 一律不进 AGPL-3.0 项目）。
- **候选**：SCNet-large/XL 的 INT8 量化版（若有）优先；BS-RoFormer/Mel-Band RoFormer 仅作离线强 baseline 与蒸馏教师，不上端侧。
- **验证**：逐比特/电平对比 + 真机全量红线 + 包体对比。
- **回滚**：模型文件与 runner 版本化，一键切回当前 SCNet。
- **风险**：高。放最后，不达标即不换。

---

## 专题 A · 音轨拆分模型选型（调研结论）

### A.1 现状对照

| 项 | 安卓端（当前） | 桌面端上游 0.8.2 |
|---|---|---|
| 分轨模型 | SCNet int8，`scnet.int8.onnx` **13MB**，MIT | htdemucs，**91MB(wgsl) / 108MB(onnx)**，MIT（旧 108MB 版为 research-only） |
| 运行时 | ONNX Runtime（ORT） | MNN（CPU）+ WGSL（WebGPU）双运行时 |
| 输入/输出 | `[1,4,2049,476]` 复数谱 → 四轨 `[1,16,2049,476]` | stereo segment → drums/bass/other/vocals |
| 段长 | 11 秒（485100 样本，476 帧） | 3.9 秒（343980 样本，段长焊死在onnx） |
| 拍点 | beat_this 83MB onnx | beat_this 41MB wgsl |

> 说明：用户所说"上游音轨拆分模型"指桌面端 htdemucs。**安卓端已经换成更小更强且 MIT 的 SCNet**，这一步事实上已领先上游；后续替换是在 SCNet 之上再找更优解。

### A.2 候选对比（MUSDB18-HQ 公开榜单 + 项目自测）

| 模型 | Vocals SDR | All/Drums SDR | 体积（量化） | 端侧可行性 | 许可证 |
|---|---|---|---|---|---|
| Spleeter 2-stem | ~5.9 | 低 | ~30MB | 高（但效果落后） | MIT |
| HT-Demucs v4 | ~9.2–9.4 | all 9.2 / drums 12.0 | 52–80MB(F16)，~59MB(Q8) | 中 | 权重原 research-only，现有 MIT 转制版 |
| **SCNet（当前 base）** | **~10.2** | all 9.25 | **13MB(int8)** | **高（已在用）** | MIT |
| **SCNet-large / XL** | **~11.1–11.2** | drums 13.0–13.4 | 需实测量化版 | 中高 | MIT（社区权重需核） |
| BS-RoFormer | **12.7–12.9（SOTA）** | drums ~14.1 | Q8 **164MB**+ | 低（端侧过重） | 多为研究权重，需核 |
| Mel-Band RoFormer | 人声 SOTA | drums 12.8 | Q8 **240MB** | 低 | 需核 |

数据源：[MUSDB18-HQ SOTA 榜](https://www.wizwand.com/sota/music-source-separation-on-musdb18-hq-test)、[MVSEP 算法指标](https://mvsep.com/zh/algorithms)、[方案调研与选型](https://github.com/EthanBAI-dev/musicmix/blob/main/docs/02-%E6%96%B9%E6%A1%88%E8%B0%83%E7%A0%94%E4%B8%8E%E9%80%89%E5%9E%8B.md)。

### A.3 关键工程结论（直接影响本计划）

1. **TTA 不值得**：MSST 实测 TTA 增益仅 0.00–0.06dB，却要多跑多次推理（[论文解读](https://neodrop.ai/post/vGv3W9prOvG)）——与"降低重复调用负载"直接冲突，**禁止用 TTA 提质量**。
2. **集成更不值得**：多模型集成 +0.01–0.2dB，时间按模型数翻倍——端侧禁用。
3. **体积红线**：RoFormer 系 Q8 即 164–240MB，是当前 SCNet 的 12–18 倍；对手机包体与内存不可接受。
4. **许可证红线**：项目 AGPL-3.0；任何 CC-BY-NC 权重不得进包或自建托管（见 `shared/modelManifest.json` 注释）。
5. **结论**：**当前 SCNet base 已是端侧性价比高点**。可选升级是 SCNet-large/XL 的 INT8 版（+约 1dB、体积可控、需复测），BS-RoFormer/Mel-Band RoFormer 只作离线教师或蒸馏来源，不上端侧。

---

## 专题 B · 重复调用模型负载：根因与量化方案

### B.1 现状（已有的减负，不要重复造）

- 会话复用：`ensureLoaded` 用 `loadedPath` + `@Synchronized`，重复调用廉价（`ScnetRunner.kt:67-98`）。
- 安装去重：`installing` Map 让多个消费者共用一次 download Promise（`nativeModels.ts:197-224`）。
- 单任务让路：`blocks=1` 分块、`separationYield` 按播放状态让出核、`inferenceEnabled` 总闸、低内存闸门。
- 附带收益共用：`withEnvelopes` 让鼓点与智能动感包络共用一次分离。

### B.2 真正缺口

多条消费链可能**各自**对同一首歌发起分离：

| 消费者 | 入口 | 是否跑 SCNet |
|---|---|---|
| 智能动感鼓轨 | `separateDrumsBandsFromUrl` | ✅ |
| 伴奏/清唱整曲分轨 | `separateStemsFromUrl` | ✅ |
| 混音鼓点 | `analyzeDrumBandsFromUrl` | ❌（纯 mel） |
| 快速包络 | `analyzeMusicEnvelopesFromUrl` | ❌（纯带通） |

若多个效果同时开启，同一段 PCM 会被多个消费者各跑一遍 11 秒窗口——**这才是"重复调用导致负载过高"的真身**。已有措施只保证"不重复加载模型"和"不重复下载"，**没有保证"不重复推理"**。

### B.3 方案（阶段 9）

1. **先量化**（不改代码）：在真机埋点统计每首歌 `OrtSession.run()` 调用次数、每窗口耗时、峰值内存、切歌时 CPU、歌词错位率；开启全效果组合形成基线。
2. **加复用层**：在阶段 1 的门面内做 `stemCache`，键 = `songId + 采样率 + 段区间`；值 = 四轨 PCM + 包络。第一个消费者触发分离，后续消费者直接取用；配合 `InstrumentalStore` 已有的持久化避免重复生成。
3. **失效与边界**：切歌/换音源清空；内存上限 LRU；取消信号贯通。
4. **验收**：同一全效果组合下 run 次数下降（目标：每首歌每窗口仅 1 次）、PerfCheck 1% low 提升、8 项播放红线不回退。
5. **回滚**：复用层可开关，关掉即回到现状。

---

## 4. 真机验证红线（每次阶段 3/5/6/9/10 后整条重跑）

1. 前台冻结后暂停/恢复；2. 切歌单后音源/歌词/主题全换；3. 单曲循环不切下一首；4. 自动横屏；5. 后台连续失败封顶；6. 通知栏拖动位置正确；7. 进程回收后从通知栏拉起恢复完整队列；8. 播放器重建后歌词不串。
歌词专项：切歌不回弹、automix 读头连续、seek 对齐（含试听片段）、手动偏移+自动校准+跨歌记忆不打架、后台恢复位置正确。

---

## 5. 不做清单（防模型引入 bug）

- 不照搬上游播放状态代码（真相在 Kotlin）。
- 不加库、不把高频值搬回 React、不做 JS 高频位置轮询。
- 不用 TTA / 多模型集成提质量（负载翻倍，收益 <0.2dB）。
- 不上 164MB+ 的 RoFormer 到端侧；不引入 CC-BY-NC 权重。
- 不删 Kotlin `MusicGateway`（WebView 冻结刚需，只能收敛）。
- 不盲目给所有 canvas 加 `will-change`；不恢复被删的 DPR 设置行。
- 不跳真机验证、不自行发版、不提交任何密钥/令牌。

---

## 6. 待你拍板

已定（v1.1）：

- 分支：`main` 为发布基线；`dev` 调音台重做与 `feat/phigros-chart` 暂不合，等完成/验证后再议。
- 顺序：先解耦（阶段 1 的断环与收口已完成），再阶段 2/3。

仍待拍板：

1. 阶段 3 试点音源是否确认 **netease** 做 Go/No-Go。
2. 阶段 7 的 MNN 替换是「仅评估出报告」还是「允许落地验证」。
3. 阶段 9 是否同意先做**纯量化埋点**（不动业务逻辑）再决定复用层范围。
4. 阶段 10 模型替换的验收阈值：SDR 持平即可，还是要求明确提升。
5. 阶段 6 DPR 默认夹值：1× 还是 1.25/1.5 折中；歌词保护选真实 DPR 通道还是 `lyricRenderScale` 补偿。
6. `dev` 的调音台重做合并时点：收尾后一次性合入，还是按文件分批（DSP → 控制台 UI → 播放控制器）。

---

## 附录 B · 本机构建备忘（v1.1 新增）

- 主机 arm64，AGP 下载的 `aapt2` 是 x86_64：构建必须加
  `-Pandroid.aapt2FromMavenOverride=/opt/android-sdk/aapt2-wrap/aapt2`（qemu 包装），否则 `mergeReleaseResources` 报 daemon 启动失败。
- Gradle 9.3.1 分发包走镜像（`mirrors.cloud.tencent.com`）才快，官方源约 0.4 MB/s。
- 模型：`npm run models:android`（hf-mirror，约 96 MB = beat_this 83 MB + scnet 13 MB）；缺失时 `verifyAutomixModels` 拦构建。
- 签名：`android/keystore.properties` + `android/folia-release.jks`（`.gitignore` 排除，不入库）。
- 出包：`npm run build:capacitor && npx cap sync android`，再
  `cd android && ./gradlew assembleRelease -Pandroid.aapt2FromMavenOverride=/opt/android-sdk/aapt2-wrap/aapt2`。

## 附录 C · 变更记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v1 | 2026-11-30 | 初版：目标×现状×路线、专题 A/B |
| v1.1 | 2026-11-30 | 补：本轮解耦/模块化结果（§1.5）、分支治理与合并现状（§1.6）、阶段 3 契约层实测结论、构建备忘；`main` 快进到发布线 |
| v1.2 | 2026-12-01 | 阶段 1 门面落地（`nativeSeparation`，含跨消费者单飞复用）；修掉全局取消串杀（作用域取消）；跨语言模型名/四轨名/事件名守底；签名字料核对；补附录 D 出包命令与沙箱内存结论 |

---

## 附录 D · 本机出包命令（v1.2 新增）

签名料已就位：`android/folia-release.jks`（别名 `folia`）+ `android/keystore.properties`（`storeFile=../folia-release.jks`，`app/build.gradle` 从 `app/` 解析，路径对得上）。两者都被 `android/.gitignore` 排除，**不进版本库**。

```bash
# 0) 前置：JDK 21（要 javac，不是 JRE）、Android SDK（platforms;android-37.0 +
#    build-tools;37.0.0 + platform-tools + ndk;29.0.14206865）、Node ≥ 24
cd android && echo "sdk.dir=/path/to/android-sdk" > local.properties

# 1) Web 产物 + 权重 + 同步
npm run build:capacitor
npm run models:android          # 两份 ONNX 落到 android/app/src/main/assets/models/
npx cap sync android

# 2) 出签名包（gradle.properties 里 -Xmx4096m 别往下压：1536m 会让 Kotlin 编译报假
#    "Unclosed comment" 并连带几百条 Unresolved reference，那是没内存，不是代码坏了）
cd android && ./gradlew assembleRelease

# 3) 验签（build-tools 里的 apksigner）
$ANDROID_HOME/build-tools/37.0.0/apksigner verify --print-certs \
  app/build/outputs/apk/release/app-release.apk
# 期望：Signer #1 certificate SHA-256 digest:
#       BC:10:0C:6E:08:EA:C6:12:44:3D:9C:96:FC:72:9A:F4:48:FD:EC:8F:E0:D3:4A:AC:B8:04:1F:57:18:ED:50:DA

# 4) 装机验证（真机红线见 §4）
adb install -r app/build/outputs/apk/release/app-release.apk
```

**沙箱为什么出不了包（结论已定性，不是配置问题）**：开发沙箱 3.9GB 内存 / 2 核，而 `android/gradle.properties` 要求 `-Xmx4096m`。实测把堆压到 2048m / 2560m / 3072m 都能一路跑到 Kotlin 编译之后，卡在 `mergeExtDexRelease` 前后被 OOM kill（三次都是同一个位置），APK 未产出。Web 构建、`cap sync`、两份权重、SDK/NDK 安装、签名配置在本沙箱内均已验证通过，只有最后一步 dex/打包过不去。

---

## 附录 · 一手证据位置

| 主题 | 文件 |
|---|---|
| SCNet 实现与段长/窗/补边 | `android/.../automix/ScnetRunner.kt` |
| 模型清单/体积/许可证 | `android/.../automix/AutomixModels.kt`、`shared/modelManifest.json` |
| 桌面端 MNN/WGSL 双运行时 | `native/folia-mnn/`、`electron/analysis/` |
| 重复调用链与已有减负 | `src/services/automix/nativeModels.ts`、`FoliaAutomixModelsPlugin.kt` |
| 内存闸门 | `src/services/aiMemoryGate.ts` |
| UI 性能缝隙 | `folia-sonnet-UI性能榨取方案.md` |
| 移植/重复/播放护栏 | `folia-sonnet-移植计划书.md` §7/§8 |
| 死代码/空 catch/常量 | `folia-sonnet-全量代码审计报告.md` |
| 解耦日志架构 | `日志抓取架构-使用说明.md` |
