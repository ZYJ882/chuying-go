# AI 网络检索记录（2026-08-28）

## KataGo 官方仓库

来源：https://github.com/lightvector/KataGo

KataGo 官方仓库说明其采用 AlphaZero-like 自我对弈训练，支持 7x7 至 19x19 棋盘、多种规则、领地/目数估计、让子与不同贴目，并提供 JSON 分析引擎接口。官方预编译程序主要面向 Windows 和 Linux；仓库说明 KataGo 本身只有 GTP 引擎、没有图形界面，需要 GUI 或应用集成。神经网络模型需要另行下载。该方案强度高、功能完整，但 Android 原生集成需要自行处理 C++/推理后端、模型文件、线程/内存和 JNI/NDK。

## Leela Zero 官方仓库

来源：https://github.com/leela-zero/leela-zero

Leela Zero 是基于 AlphaGo Zero 论文、使用 MCTS 与深度残差网络的开源围棋引擎。官方页面显示代码采用 GPLv3 或更高版本，部分第三方目录有各自兼容许可证。其定位是引擎而非移动端 UI，需要额外网络权重和平台适配。官方仓库页面显示最近提交距当前已有多年，Android 运行通常依赖社区移植或自行编译，不适合作为当前 Expo 应用的低成本直接替换。

## ONNX Runtime Mobile 官方文档

来源：https://onnxruntime.ai/docs/tutorials/mobile/

官方移动端流程是准备适合场景的 ONNX 模型、将模型转换为 ONNX、集成 ONNX Runtime Mobile、在设备上测量性能，并通过量化和自定义运行时缩小模型与二进制。官方文档指出 INT8 量化可将 32 位权重规模大致降至四分之一，并可通过仅保留模型所需算子的自定义运行时进一步减小 Android 包体。该路线使 KataGo 类神经网络具备 Android 集成可能，但仍需完成模型转换、算子覆盖、JNI/原生模块和设备性能调优。

## KataGo 最新官方 README 状态

来源：https://github.com/lightvector/KataGo/blob/master/README.md

页面显示 KataGo 官方 README 在 2026-08-25 仍有更新；官方定位仍是 GTP 引擎，支持多尺寸棋盘、多种规则、领地/目数估计、让子与 JSON 分析接口。官方预编译发布主要面向 Windows/Linux；Android 需要自行构建或依赖社区移植。许可证需在集成前按 KataGo 仓库 LICENSE 和所使用模型的具体许可逐项核验。

## 当前项目基准

脚本：`scripts/benchmark-ai.ts`。场景为 9 路棋盘、固定种子、AI 对均匀随机合法着法，每种执子颜色 30 局。最新运行结果：AI 执黑胜 12/30，胜率 40.0%，平均胜差 23.23 目；AI 执白胜 26/30，胜率 86.7%，平均胜差 24.63 目；两组平均对局长度均为 243 手。该测试只代表“对随机对手”的相对表现，不能等价换算为业余段位，也不能证明对强引擎的强度。执黑结果偏弱且与执白差异较大，说明当前启发式评价和开局/局面策略仍不稳定。

## KataGo Android ARM64 官方议题

来源：https://github.com/lightvector/KataGo/issues/829

KataGo 官方议题回复明确表示 ARM 芯片可以支持，但当时没有官方 ARM64 发布包；在 Android 手机上通常需要 Termux/Linux 环境或社区 APK。该信息支持“强度最佳但原生移动集成成本高”的判断，不能把桌面版 KataGo 二进制直接当作 Expo APK 依赖。
