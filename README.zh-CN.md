<p align="center"><img src="app/assets/brand/ait-pulse.svg" width="96" height="96" alt="AIT Pulse"></p>

<h1 align="center">AIT Pulse</h1>
<p align="center"><em>本地优先的试验计划编排、实时甘特指挥与只读大厅进度看板</em></p>

<p align="center">简体中文 · <a href="README.md">English</a></p>

## 当前状态

源码版本 **v0.5.8**（`Apache-2.0`），隶属 [OpenAstronautics AIT Software Collection](https://github.com/OpenAstronautics/AITSoftwareCollection)。指挥端（**AIT Pulse**）、同步服务管理端（**AIT Pulse Server**）与只读看板（**AIT Pulse Board**）三端共用统一版本 `0.5.7`。

> **验证边界：** 已在 Windows 10/11 x64 上验证源码构建、单元/接口/并发测试、内置 16 项合成演示流程，以及隔离环境下的用户会话模式三端联动。Windows SCM 系统服务注册（`PulseService.cs`）与签名安装包交付仍需按目标环境单独完成管理员级验证。

## 0.5.8 更新

任务编辑窗口合并了排时、程序状态、高亮、警告和干涉设置。新版中心一次保存整项修改，一次撤销即可还原。连接旧中心时请分开保存两部分。浏览器看板改用仅限当前会话的只读标识，升级后可能需要重新配对。兼容接口使用公网 HTTPS 地址，内网 IPv4 部署请选择局域网模式。

## 0.5.7 更新

程序状态、干涉与警告、项目库选取、显示设置、语言和操作确认统一采用工作内容编辑器的布局。窗口变窄时表单自动转为单列，仅正文滚动。干涉范围为“选定分系统”时，可使用多选按钮指定影响对象。

现有功能包括独立显示设置、可分别设置当前时间前后时长的并行负载总览、手动暂停与恢复跟随、任务拖动时的边缘滚动和编辑留白、程序运行时从左向右的充能动效、用户中心就绪检测、七种任务状态、程序序列事件、候选项目库、可搜索的右侧标签页与独立对话、语言设置和只读 MCP 适配器。详见 [现场工作流与兼容协议](docs/field-contract.md)。本次源码标签不包含 Windows 安装包。

### 模型连接与任务动效

在指挥端右侧新建侧边聊天。默认本地查询可读取负载、选中任务和干涉提示。使用模型时需自行选择连接并填写配置。

| 连接 | 配置方法 |
| --- | --- |
| DeepSeek 局域网 | 填写内网 IPv4 或回环地址、端口和部署模型名。服务需支持 OpenAI 兼容的 Chat Completions。建议使用 HTTPS，HTTP 会明文传输问题、回答和可能填写的密钥。 |
| DeepSeek 官方 API | 使用 DeepSeek 的 API Key 和可用模型名，固定调用[官方对话接口](https://api-docs.deepseek.com/)。 |
| OpenAI 官方 API · GPT | 填写 OpenAI API Key 和可用的 GPT 模型名。[Responses API](https://developers.openai.com/api/docs/guides/text) 请求设置 `store: false`，API 用量与 ChatGPT 订阅分开计费。 |
| 兼容接口 | 填写 HTTPS 基址或完整的聊天补全地址。回环地址也支持 HTTP。 |

局域网和兼容接口默认使用 `/v1/chat/completions`，常用路径见[接口说明](docs/field-contract.md)。如需其他前缀，请在启动指挥端前将本机环境变量 `AIT_PULSE_MODEL_PATH` 设为完整路径，例如 `/lab/v2/chat/completions`。

发送时模型会收到问题和当前连接的近期对话。可单独勾选附带预览中的统计摘要，仅含计数。请勿在提问中输入密钥或敏感信息。切换连接会清除密钥及共享授权。清空或关闭对话会丢弃消息。模型回复仅作文本展示，不能修改计划。

青蓝色向右充能代表程序运行中，琥珀色双环脉动代表程序完成、实验待确认。两者保持任务运行底色和时间跨度。关闭动态效果后仍保留不同的边框标记。

## 功能范围

- **指挥端（`AIT-Pulse`）**：导入四列 `.xlsx` 工作计划、可视化编排任务时段与共享并行组、管理可复用 `.aitprofile` 场景名单与 `.aitseq` 序列、支持七种排程与执行状态与撤销重做，并内置 16 项合成灯光联排演示（固定在 12:30），含全局及局部干涉阴影。
- **同步中心（`AIT-Pulse-Server`）**：本机 HTTPS/TLS 同步中心，支持配对码签发、证书指纹校验、总指挥/操作员/只读三类角色授权、并发推送与 JSON/SQLite 备份恢复。
- **独立看板（`AIT-Pulse-Board`）**：面向第二屏幕或大厅投影的只读看板，在原生 IPC 与服务端接口双层强制拒绝写操作。

## 明确不做

- 默认工作流保持本地运行。用户主动配置模型并发送请求时，模型收到问题及用户选择发送的场次摘要。
- 不向只读看板授予任何计划修改或备份导出权限。
- 不在 Git 历史中提交第三方 Python 运行时或安装器二进制（构建期按 `app/THIRD-PARTY.txt` 准备）。

## 从源码构建（Windows x64）

前置工具：PowerShell 7+、Git, Node.js 22.12+、Rust 1.85+（MSVC）、Python 3.11+（含 `openpyxl`、`defusedxml`，Server 另需 `cryptography`）、.NET Framework 4.x `csc.exe`（可选 SCM 工作进程）与 NSIS 3.x（可选安装包）。

1. **准备共享包（`@ait/ait-ui@0.3.0` 与 `@ait/ait-sdk@0.3.0`）**：

```powershell
# 从 GitHub 按标签以 LF 换行检出，核对提交、包大小及哈希
./bootstrap.ps1

# 从本地导入共享包。npm 缓存齐全时可追加 -Offline。
./bootstrap.ps1 -VendorDir <共享包目录>

# 或直接从保留 LF 的干净 ait-ui / ait-sdk 指定提交检出构建：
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

- `@ait/ait-ui` `0.3.0`（[OpenAstronautics/ait-ui](https://github.com/OpenAstronautics/ait-ui)，Apache-2.0）
- `@ait/ait-sdk` `0.3.0`（[OpenAstronautics/ait-sdk](https://github.com/OpenAstronautics/ait-sdk)，Apache-2.0）
- Windows 10/11 x64 系统共享 Evergreen WebView2 运行时
- 第三方组件许可清单：[app/THIRD-PARTY.txt](app/THIRD-PARTY.txt)

## 架构与文档

- [ARCHITECTURE.md](ARCHITECTURE.md)（AIT-4L v0.3.0，固定标准提交 `dc5ba6feebb8`）
- [docs/AIT-MERIDIAN.md](docs/AIT-MERIDIAN.md)
- [user/USER-MODE.md](user/USER-MODE.md)

## 许可证与数据边界

本仓库采用 [Apache License 2.0](LICENSE) 开源许可，详见 [NOTICE](NOTICE)。所有内置演示（`app/samples/demo.*`）、空表模板与测试夹具均使用完全虚构的合成数据。
