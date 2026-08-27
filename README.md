# 褚嬴围棋

这是一个基于 **Expo / React Native** 与 Node.js 的围棋应用源码包，包含人机对弈、基础围棋规则、轻量策略 AI，以及两台设备在同一局域网内的实时对战功能。

## 源码包内容

| 目录或文件 | 用途 |
|---|---|
| `app/`、`components/` | Expo Router 页面与界面组件。 |
| `lib/go-engine.ts` | 围棋规则与轻量策略 AI。 |
| `lib/lan-game.ts` | 客户端局域网实时通信封装。 |
| `server/lan-game-server.ts` | 服务端权威房间与对局同步逻辑。 |
| `server/_core/index.ts` | HTTP 与实时服务启动入口。 |
| `tests/` | 规则测试与局域网端到端测试。 |
| `scripts/benchmark-ai.ts` | AI 对随机合法着法的固定种子基准。 |
| `交付说明-围棋AI与局域网对战.md` | AI 审计、功能说明、安全边界与完整验证记录。 |
| `ai-benchmark-output.json` | 已运行的双颜色 9 路 AI 基准输出。 |

> 本压缩包**不包含** `node_modules`、Expo/Metro 缓存、Web 导出目录和失败 Android 构建产生的临时原生目录。它们均可由 `pnpm-lock.yaml` 和项目配置在本机重新生成，因此不会影响源码完整性或可复现性。

## 本机运行

请先安装 Node.js 22 或更高版本，以及 pnpm 9。进入项目目录后执行：

```bash
pnpm install
pnpm dev
```

该命令会同时启动以下服务：

| 服务 | 默认地址 | 用途 |
|---|---|---|
| 移动/Web 开发入口 | `http://localhost:8081` | 启动 Expo 开发服务。 |
| 围棋实时服务 | `http://localhost:3000` | 提供局域网房间和权威对局判定。 |

如只需启动局域网服务端，可执行：

```bash
pnpm dev:server
```

## 局域网对战

电脑和两台手机需处于同一可信 Wi‑Fi/局域网。电脑执行 `pnpm dev:server` 后，查找电脑的局域网 IPv4 地址，例如 `192.168.1.20`。两台手机在应用的“局域网对战”中填写：

```text
http://192.168.1.20:3000
```

一名玩家创建房间并将 6 位房间号交给另一名玩家；另一名玩家使用同一地址和房间号加入。电脑系统防火墙需允许局域网访问 TCP 3000。

## 质量检查与 AI 基准

```bash
pnpm lint
pnpm check
pnpm test
pnpm exec tsx scripts/benchmark-ai.ts
```

当前规则和局域网测试共 8 项通过，另有 1 项原有认证测试按项目默认配置跳过。AI 是单步启发式策略，适合入门陪练，不代表职业或稳定段位棋力；具体限制与基准结果见交付说明。

## Android 构建说明

本项目可以在安装 Android SDK、JDK 与 Gradle 依赖的本机/CI 环境中通过 Expo 生成原生工程后构建。推荐使用 Android Studio 或具备足够内存的 CI 构建环境；React Native 新架构的原生编译需要较高资源。局域网 HTTP 通信已在 Expo 配置中为 Android 与 iOS 真机准备相应的网络设置。
