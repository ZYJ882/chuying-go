# 完全离线围棋 AI：模型初筛记录

## 候选：Kaya KataGo ONNX Models

- 转换仓库：https://github.com/kaya-go/katago-onnx
- 模型库：https://huggingface.co/kaya-go/kaya
- 模型来源：官方 KataGo PyTorch checkpoint 的 ONNX 转换版本。
- 模型格式：FP32（偏浏览器/WASM）、FP16（原生应用的 CoreML/CUDA/DirectML 等场景）、UINT8（内存受限设备；转换仓库标注约为 FP32 的四分之一权重体积）。
- 模型网络：模型库页面列出 kata1 b28c512 等 28 block、512 channel 网络，属于强度导向的大型网络，并非专门为手机设计的小模型。
- 许可证：转换仓库是 AGPL-3.0；模型库页面明确声明原始 KataGo 神经网络权重与 ONNX 转换/工具均为 MIT。实验包如直接打包模型，应以模型库的 MIT 声明及 KataGo 模型原始许可为准，并在仓库中保留 LICENSE/NOTICE；不要将 AGPL 转换代码并入 APK。

## 初步风险

1. ONNX 推理只能给出 policy/value 网络输出，并不能独立形成强围棋 AI；还需要实现或复用 MCTS、合法落子、局面历史和时间/访问次数控制。
2. 28 block、512 channel 网络的移动端模型与 MCTS 计算压力很高。UINT8 可以减轻模型存储和内存，但不能消除树搜索的 CPU 消耗。
3. Expo 应用需要原生 Android 模块或自定义开发构建来调用 ONNX Runtime，不能仅通过纯 TypeScript/Expo Go 完成。
4. 因此本实验包应先做“离线网络策略/价值推理 + 小棋盘、低访问次数”原型，而不是承诺 19 路满强度实时对弈。

## Expo 与 ONNX Runtime 实现依据

- Expo 原生模块教程：https://docs.expo.dev/modules/native-module-tutorial/
  官方示例使用 Android Kotlin `Module` 与 `ModuleDefinition` 对 JS 暴露函数；本地模块可通过项目原生构建自动链接。实验包应使用该结构封装 ONNX Runtime，而不能依赖 Expo Go。
- ONNX Runtime Mobile：https://onnxruntime.ai/docs/tutorials/mobile/
  官方要求模型可装入设备磁盘和内存；INT8 量化可使原 32 位权重规模约降至四分之一；自定义运行时可只保留模型所需算子以减少 AAR/JNI 体积。

## 可行性判断

候选 UINT8 模型的远端 `Content-Length` 为 **75,176,902 bytes**（约 71.7 MiB）。这适合作为独立实验 APK 资源，但不适合无提示地加入当前约 35 MiB 的稳定包。即使使用量化模型，完整强 AI 仍需要 MCTS；本次原型的目标是验证“完全离线模型加载与单次 policy/value 推理”，并提供可控访问次数的 MCTS 接口，而非承诺 19 路职业级实时对弈。

## 输入/输出与运行时验证

- KataGo 官方 `nninputs.cpp`：https://github.com/lightvector/KataGo/blob/master/cpp/neuralnet/nninputs.cpp
  该文件是 KataGo 完整特征编码的权威来源。模型检查确认本候选网络要求 `bin_input` 为 `[batch, 22, height, width]`、`global_input` 为 `[batch, 19]`，并输出 policy、value、ownership 等多头结果。完整 22 平面还涉及气、梯子、历史等信息，不能仅用“黑白棋子”填充后就宣称棋力正确。
- ONNX Runtime Java API：https://onnxruntime.ai/docs/get-started/with-java.html
  官方支持用 `FloatBuffer` 建立 `OnnxTensor`，以输入节点名组成 `Map` 调用 `OrtSession.run`，并要求用可关闭的 `Result` 释放输出资源。Android 原生模块将遵循该资源管理方式。

## 本机 CPU 验证

候选 UINT8 模型已下载并通过 SHA-256 校验：`d9ea9db19c59f3934ef566abb8d296b3e94a22916a88352810499d02c88c5828`。标准 ONNX Runtime CPUExecutionProvider 可以创建会话，空 19×19 输入的平均单次前向推理为 **207.55 ms**（本机 Linux CPU），会话创建为 **206.54 ms**。这证明模型图可运行，但它只是服务器 CPU 基准，不能替代真机耗时、温度或内存实测。
