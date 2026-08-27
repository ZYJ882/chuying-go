# 第三方声明：离线 AI 实验包

本文件适用于“褚嬴围棋·离线AI实验”版本 `0.1.0`（包名 `com.app.weiqinativeapp.offlineai`）及其包含的离线模型与推理运行时。

| 组件 | 使用方式 | 来源与许可 |
|---|---|---|
| KataGo 派生 UINT8 ONNX 权重 | 作为 APK 本地 assets 的神经网络参数文件；不从网络下载 | [kaya-go/kaya][1] 模型库页面声明原始 KataGo 权重与 ONNX 转换工具为 MIT。模型文件：`kata1-b28c512nbt-adam-s11165M-d5387M.uint8.onnx`；SHA-256：`d9ea9db19c59f3934ef566abb8d296b3e94a22916a88352810499d02c88c5828`。 |
| KataGo | 模型权重的上游项目 | [lightvector/KataGo][2]（MIT License）。 |
| ONNX Runtime Android | APK 中的 `libonnxruntime.so` 和 JNI 桥接，用于设备侧 ONNX 推理 | [Microsoft ONNX Runtime][3]（MIT License）。版本：`1.23.2`。 |

本实验项目**没有复制、链接或分发** `kaya-go/katago-onnx` 的转换代码。该参考转换项目为 AGPL-3.0 [4]；它不应被视为本项目的依赖或许可证来源。

完整许可证文本请分别以各上游项目仓库或发布页提供的文本为准。本项目的发布说明应始终同时提供本 NOTICE、模型来源和模型校验值。

[1]: https://huggingface.co/kaya-go/kaya "Kaya KataGo ONNX Models"

[2]: https://github.com/lightvector/KataGo "KataGo"

[3]: https://github.com/microsoft/onnxruntime "ONNX Runtime"

[4]: https://github.com/kaya-go/katago-onnx "KataGo ONNX conversion reference"
