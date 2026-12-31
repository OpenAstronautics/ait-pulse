<p align="center"><img src="app/assets/brand/ait-pulse.svg" width="96" height="96" alt="AIT Pulse"></p>

<h1 align="center">AIT Pulse</h1>
<p align="center"><em>本地优先的试验计划编排、实时甘特指挥与只读大厅进度看板</em></p>

<p align="center">简体中文 · <a href="README.md">English</a></p>

## 0.7.2 · 未发布

AIT Pulse 属于 [AIT Software Collection](https://github.com/OpenAstronautics/AITSoftwareCollection)。这里提供指挥端、服务器端和看板端的源码。**0.7.2 尚未打标签，也没有发布安装包。** 详见[更新日志](CHANGELOG.zh-CN.md)和[部署与验收指南](deploy/README.md)。

## 选择工作方式

| 使用场景 | 起步方式 |
| --- | --- |
| Windows 单机 | 在指挥端（`AIT-Pulse`）打开单机工作库，载入合成演示或导入四列 Excel 计划。第二块屏幕可打开内置大厅。 |
| 多人协同 | 选择 Windows 用户中心、Windows 服务或 Linux 容器之一。核对中心 HTTPS 地址和证书指纹，为总指挥、协同指挥和只读看板分别签发一次性注册码。桌面端先核对指纹再配对。 |
| 浏览器 | 使用受信任的中心 HTTPS 地址。指挥人员访问 `/control`，只读终端访问 `/board`，用完退出登录。管理员明确开放后，`/hall` 可免配对访问。 |

总指挥负责发布现场，协同指挥按权限编辑。看板只读，视图、时间范围和显示设置独立保存。免配对大厅会向所有能访问的人展示数量、日期、编号、状态和时段。若开放大厅简称，请先逐项确认内容适合公开。

同一现场只由一个中心写入。多个中心不能共用可写数据目录。断线时客户端保留原数据源，停止远程写入。单机工作库不会自动合并。IP、mDNS、企业 DNS 和路由器 DNS 可以组合启用。请分别核对监听范围、防火墙、名称解析和证书覆盖。并行启动器和 Compose 示例的宿主端口默认仅供本机访问。

## 开始测试与回访

1. 新建草稿，编排任务时段和并行组，设置程序状态、警告与干涉范围。可复用 `.aitprofile` 场景名单与 `.aitseq` 序列。拖动负载概览上的滑窗查看计划，点「定位现在」恢复跟随。
2. 总指挥启动测试后，中心在 `sessions/<场次标识>.sqlite` 持续记录本场测试，在 `catalog.sqlite` 中建立索引。仅保存草稿不会生成已执行场次。测试可暂停、继续。正常结束前处理仍在运行的任务和程序，异常终止需填写原因。
3. 已结束场次可在「历史档案」中回访、导出。通过「导入与回访」打开兼容的 Pulse 单场 SQLite 文件，大小上限为 32 MiB。导入副本在 `imported/` 中只读保存，不替换当前现场。授权信息独立保存，档案仍可能含有任务名称、参加单位和备注。

各终端默认跟随系统时区，录入时可选择 UTC 或显示时区。计划存储和交换沿用 UTC+08:00 基准。中心可监测 NTP 偏差或在应用内校时，操作系统时钟保持不变。详见[时间设置](docs/site-time.md)。

### 备份和未收到保存回执时的处理

自动备份取一个一致的修订点，期间可以继续读写。例如开始取快照时为 R1，备份完成时现场已到 R6，恢复这份备份会回到 R1。之后的修改需要后续备份覆盖。通过校验后才替换文件并轮换旧备份。手动备份和恢复仍为排他操作。自动备份期间如需整库恢复、删除或清空档案，请等备份结束再操作。

未收到保存回执时，先核对最新计划和修订号。在同一窗口、连接和场次中原样重试，会复用原请求。重连不会自动重发修改。刷新窗口、切换数据源或重新配对后，请核对结果再提交。

整机迁移前请停服，另行妥善保存整个数据目录，包含配置、授权、证书和回收区。单场导出或应用内备份无法单独完成整机迁移。请在独立目录验证恢复。详见[在线备份与写入确认](docs/online-backup-072.md)和[启动恢复](docs/recovery-071.md)。

## 模型连接与任务动效

在指挥端右侧新建侧边聊天。默认本地查询可读取负载、选中任务和干涉提示。使用模型时需自行选择连接并填写配置。

| 连接 | 配置方法 |
| --- | --- |
| DeepSeek 局域网 | 填写内网 IPv4 或回环地址、端口和部署模型名。服务需支持 OpenAI 兼容的 Chat Completions。建议使用 HTTPS，HTTP 会明文传输问题、回答和可能填写的密钥。 |
| DeepSeek 官方 API | 使用 DeepSeek 的 API Key 和可用模型名，固定调用[官方对话接口](https://api-docs.deepseek.com/)。 |
| OpenAI 官方 API · GPT | 填写 OpenAI API Key 和可用的 GPT 模型名。[Responses API](https://developers.openai.com/api/docs/guides/text) 请求设置 `store: false`，API 用量与 ChatGPT 订阅分开计费。 |
| 兼容接口 | 填写公网 HTTPS 基址或完整的聊天补全地址。回环地址也支持 HTTP。内网私有 IPv4 服务请选择 DeepSeek 局域网模式。 |

局域网和兼容接口默认使用 `/v1/chat/completions`，常用路径见[接口说明](docs/field-contract.md)。如需其他前缀，请在启动指挥端前将本机环境变量 `AIT_PULSE_MODEL_PATH` 设为完整路径，例如 `/lab/v2/chat/completions`。

发送时模型会收到问题和当前连接的近期对话。可单独勾选附带预览中的统计摘要，仅含计数。请勿在提问中输入密钥或敏感信息。切换连接会清除密钥及共享授权。清空或关闭对话会丢弃消息。模型回复仅作文本展示，不能修改计划。

青蓝色向右充能代表程序运行中，琥珀色双环脉动代表程序完成、实验待确认。两者保持任务运行底色和时间跨度。关闭动态效果后仍保留不同的边框标记。

## 源码检查

在仓库根目录使用 Python 3.11 和 Node.js 24。第一条命令无需打包运行时、图形界面或 npm 安装。后两条用于 Windows 本机回环 HTTPS 测试，建议使用独立 Python 环境。

```powershell
python -B qa/source-checks.py
python -m pip install --only-binary=:all: cryptography==51.0.1 cffi==2.1.1 pycparser==3.12
python -B qa/source-checks.py --tls-only
```

[Pulse CI](.github/workflows/ci.yml) 在 Linux（Python 3.12）和 Windows（Python 3.11）运行源码回归。两端均校验平台依赖哈希，并通过 `python -B qa/mdns-loopback.py` 在回环接口检查发现功能。Windows 另测 TLS 重连和并发写入。GitHub 单独管理 CodeQL。自动检查使用合成数据。现场网络、证书信任、Windows 系统服务安装和签名包需要另行验收。

## 构建与部署

Windows x64 构建需要 PowerShell、Git、Node.js 与 npm、Python 3.11、Rust MSVC 工具链、Windows SDK、.NET Framework x64 C# 编译器及 WebView2。引导脚本会按 [libraries.json](libraries.json) 校验共享包。也可用 `-VendorDir` 指定预构建包，或用 `-SharedRoot` 指定保持 LF 换行的干净依赖仓。缓存齐全时可加 `-Offline`。

```powershell
./bootstrap.ps1
node bundle.mjs
node --test qa/exchange.test.mjs
```

在 `app/runtime` 准备 Windows x64 应用本地 Python 运行时，包含 openpyxl 3.1.5、et_xmlfile 2.0.0 和 defusedxml 0.7.1。按[组件清单](app/THIRD-PARTY.txt)及[发现依赖锁定文件](deploy/requirements-win-discovery.txt)在 `app/server-extra` 准备证书和发现依赖。执行 `./build.ps1 -RunTests` 编译三端并运行 Rust 测试。运行时和构建产物不纳入 Git。

Linux amd64 中心按[镜像构建步骤](deploy/README.md#源码构建)准备，使用 [Compose](deploy/compose.yaml) 为每个中心分配独立持久卷。升级时沿用原工程名和卷名。

## 相关资料

- [架构说明](ARCHITECTURE.md) · [AIT Meridian](docs/AIT-MERIDIAN.md) · [Windows 用户模式](user/USER-MODE.md)
- [现场工作流与兼容性](docs/field-contract.md) · [ait-ui 0.3.0](https://github.com/OpenAstronautics/ait-ui) · [ait-sdk 0.3.0](https://github.com/OpenAstronautics/ait-sdk)
- [Apache License 2.0](LICENSE) · [NOTICE](NOTICE) · [第三方许可](app/THIRD-PARTY.txt)

内置演示、模板和自动验收样例均使用合成数据。
