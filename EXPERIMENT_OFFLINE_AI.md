# 离线 KataGo ONNX 实验包

## 定位

本分支是 `experiment/offline-katago-onnx`，用于验证 Android 设备在**不连接网络、不请求远程服务**的条件下，能否加载量化 KataGo 派生 ONNX 网络并完成本地推理。它使用不同应用包名 `com.app.weiqinativeapp.offlineai`，可与稳定版并存安装。

> 该实验包验证的是「模型已经在设备本地、Android 原生 ONNX Runtime 可运行、前向推理链路可调用」。完整强 AI 还需要正确编码 KataGo 的 22 个输入平面，并完成受时间和访问次数约束的 MCTS；在这些工作与真机性能校准完成前，不能将本实验功能标作策略级对弈 AI。

## 模型和许可证

| 项目 | 内容 |
|---|---|
| 模型 | `kata1-b28c512nbt-adam-s11165M-d5387M.uint8.onnx` |
| 模型格式 | UINT8 ONNX |
| 模型大小 | 75,176,902 bytes（约 71.7 MiB） |
| 模型 SHA-256 | `d9ea9db19c59f3934ef566abb8d296b3e94a22916a88352810499d02c88c5828` |
| 模型来源 | [Kaya KataGo ONNX Models][1] |
| 模型许可 | 模型库声明原始 KataGo 权重和 ONNX 转换工具为 MIT [1]；发布时应保留对应许可证与 NOTICE。 |
| 转换参考 | `kaya-go/katago-onnx` 的转换代码是 AGPL-3.0；本项目未嵌入该转换代码 [2]。 |
| 推理运行时 | `com.microsoft.onnxruntime:onnxruntime-android:1.23.2` |

## 实验包内功能

安装实验 APK 后，打开首页设置，在“实验功能”中选择“离线强 AI 实验”，再运行“离线模型诊断”。模块会将 APK 内置的 ONNX 模型复制到应用私有文件目录，在设备本地创建 ONNX Runtime Session，并对 19 路空棋盘输入执行一次 policy/value 前向推理。全过程没有 HTTP、Socket 或模型下载请求。

模型输入是 `bin_input`（`[1,22,19,19]`）和 `global_input`（`[1,19]`）；诊断页显示策略条目数、前向推理耗时和价值输出。KataGo 的完整输入编码包含棋子、气、梯子、历史等特征，具体应以官方 `nninputs.cpp` 为准 [3]。

## 已验证项目

| 验证项目 | 结果 |
|---|---|
| Python ONNX Runtime CPU 加载 | 通过；候选模型可创建 Session |
| 本机 19 路空输入推理 | 通过；平均 207.55 ms，仅作 Linux CPU 基线 |
| Expo 本地原生模块自动链接 | 通过 |
| Kotlin ONNX 模块 Release 编译 | 通过 |
| TypeScript 类型检查、ESLint、规则与局域网测试 | 通过；11 项通过、1 项既有认证测试跳过 |
| Android APK 签名 | v2 签名验证通过 |
| APK 内置资产 | 已确认包含 arm64 ONNX Runtime 原生库与 UINT8 ONNX 模型 |

ONNX Runtime 官方指出，移动端模型必须能装入设备磁盘与内存；INT8 量化可将原 32 位权重的规模约缩减四倍，并可以使用仅保留所需算子的自定义运行时降低二进制体积 [4]。本实验未启用 GPU 加速或自定义裁剪运行时，因此不同 Android 机型的实际首次加载时间、峰值内存与热量需要进一步实测。

## 稳定版策略

稳定版 `main` 分支不包含 ONNX Runtime、75 MiB 模型文件或实验页面；用户不下载实验 APK 就不会受到包体或运行时影响。实验分支可在验证 MCTS、全特征编码、19 路性能和真机稳定性后再考虑合并。

## References

[1]: https://huggingface.co/kaya-go/kaya "Kaya KataGo ONNX Models"

[2]: https://github.com/kaya-go/katago-onnx "KataGo ONNX 转换项目"

[3]: https://github.com/lightvector/KataGo/blob/master/cpp/neuralnet/nninputs.cpp "KataGo 官方神经网络输入编码"

[4]: https://onnxruntime.ai/docs/tutorials/mobile/ "ONNX Runtime 官方移动端部署文档"
