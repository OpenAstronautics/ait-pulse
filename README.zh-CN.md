<p align="center"><img src="app/assets/brand/ait-pulse.svg" width="96" height="96" alt="AIT Pulse"></p>

<h1 align="center">AIT Pulse</h1>
<p align="center"><em>本地优先的试验计划编排、实时甘特指挥与只读大厅进度看板</em></p>

<p align="center">简体中文 · <a href="README.md">English</a></p>

## 当前状态

公开版本 **v0.4.3**（`Apache-2.0`），隶属 [OpenAstronautics AIT Software Collection](https://github.com/OpenAstronautics/AITSoftwareCollection)。指挥端（**AIT Pulse**）、同步服务管理端（**AIT Pulse Server**）与只读看板（**AIT Pulse Board**）三端共用统一版本 `0.4.3`。

> **验证边界：** 已在 Windows 10/11 x64 上验证源码构建、单元/接口/并发测试、内置 16 项合成演示流程，以及隔离环境下的用户会话模式三端联动。Windows SCM 系统服务注册（`PulseService.cs`）与签名安装包交付仍需按目标环境单独完成管理员级验证。

## 当前开发候选版

0.5.6 重整大厅展示与场景配置，干涉带标明来源并从来源行向上下扩散。点击图例可聚焦一个来源。

现有功能包括独立显示设置、可分别设置当前时间前后时长的并行负载总览、手动暂停与恢复跟随、任务拖动时的边缘滚动和编辑留白、程序运行时从左向右的充能动效、用户中心就绪检测、七种任务状态、程序序列事件、候选项目库、可搜索的右侧标签页与独立对话、语言设置和只读 MCP 适配器。详见 [现场工作流与兼容协议](docs/field-contract.md)。公开发布版本仍为 0.4.3。

## 功能范围

- **指挥端（`AIT-Pulse`）**：导入四列 `.xlsx` 工作计划、可视化编排任务时段与共享并行组、管理可复用 `.aitprofile` 场景名单与 `.aitseq` 序列、支持七种排程与执行状态与撤销重做，并内置 16 项合成灯光联排演示（固定在 12:30），含全局及局部干涉阴影。
- **同步中心（`AIT-Pulse-Server`）**：本机 HTTPS/TLS 同步中心，支持配对码签发、证书指纹校验、总指挥/操作员/只读三类角色授权、并发推送与 JSON/SQLite 备份恢复。
- **独立看板（`AIT-Pulse-Board`）**：面向第二屏幕或大厅投影的只读看板，在原生 IPC 与服务端接口双层强制拒绝写操作。

## 明确不做

- 默认工作流保持本地运行。用户主动配置模型并发送请求时，模型收到问题及用户选择发送的场次摘要。
- 不向只读看板授予任何计划修改或备份导出权限。
- 不在 Git 历史中提交第三方 Python 运行时或安装器二进制（构建期按 `app/THIRD-PARTY.txt` 准备）。

## 从源码构建（Windows x64）

前置工具：PowerShell 7+、Node.js 20+、Rust 1.85+（MSVC）、Python 3.11+（含 `openpyxl`、`defusedxml`，Server 另需 `cryptography`）、.NET Framework 4.x `csc.exe`（可选 SCM 工作进程）与 NSIS 3.x（可选安装包）。

1. **准备本地共享包（`@ait/ait-ui@0.2.1` 与 `@ait/ait-sdk@0.2.0`）**：

```powershell
# 本地验证（候选包尚未公开发布，已放入 vendor 时使用）
./bootstrap.ps1

# 离线导入（使用已下载的共享包目录并校验 SHA-256）：
./bootstrap.ps1 -VendorDir <共享包目录>

# 或直接从干净的 ait-ui / ait-sdk 指定提交检出构建：
./bootstrap.ps1 -SharedRoot <两库共同父目录>
```

2. **构建前端共享包并运行确定性测试**：

```powershell
node bundle.mjs
node --test qa/exchange.test.mjs
cargo test --manifest-path host/Cargo.toml --locked
```

3. **准备本地 Python 运行时（`app/runtime` 与 `app/server-extra`）**：按 `app/THIRD-PARTY.txt` 从 python.org 与 PyPI 准备运行环境后，执行 `./build.ps1 -RunTests` 构建三端桌面程序。

## 依赖说明

- `@ait/ait-ui` `0.2.1`（[OpenAstronautics/ait-ui](https://github.com/OpenAstronautics/ait-ui)，Apache-2.0）
- `@ait/ait-sdk` `0.2.0`（[OpenAstronautics/ait-sdk](https://github.com/OpenAstronautics/ait-sdk)，Apache-2.0）
- Windows 10/11 x64 系统共享 Evergreen WebView2 运行时
- 第三方组件许可清单：[app/THIRD-PARTY.txt](app/THIRD-PARTY.txt)

## 架构与文档

- [ARCHITECTURE.md](ARCHITECTURE.md)（AIT-4L v0.3.0，固定标准提交 `dc5ba6feebb8`）
- [docs/AIT-MERIDIAN.md](docs/AIT-MERIDIAN.md)
- [user/USER-MODE.md](user/USER-MODE.md)

## 许可证与数据边界

本仓库采用 [Apache License 2.0](LICENSE) 开源许可，详见 [NOTICE](NOTICE)。所有内置演示（`app/samples/demo.*`）、空表模板与测试夹具均使用完全虚构的合成数据。
