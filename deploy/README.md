# AIT Pulse 0.7.2 内网部署与验收

## 在保留旧安装的 Windows 电脑上试用

使用交付目录根部的启动器。双击 Start-Server.cmd，等待看到「中心运行中」。初次启动自动选取可用端口，地址以概览为准。默认只监听 127.0.0.1，选择 mDNS 但不广播。请保留服务器窗口或让它停留在托盘中。

1. 在「运行概览」复制接入信息。该文本包含 HTTPS 地址和 SHA-256 指纹，不含注册码。
2. 在「终端授权」选择总指挥，填写终端使用者并签发一次性注册码。每台终端独立签发，15 分钟有效。按可信渠道分别传递接入信息与注册码。
3. 双击 Start-Control.cmd。标题栏点击「单机工作库」→「输入地址」，粘贴接入信息，点「填入连接信息」。核对指纹后填写终端名和注册码，配对。也可手工输入各字段。首次进入的是独立空库，可在该测试库中载入合成演示。原单机模式与内置大厅仍可使用。
4. 双击 Start-Board.cmd。在「连接与显示」粘贴接入信息，另签只读码配对。也可在中心「网络与访问」先预览再开启免配对大厅，在看板选「免配对大厅」。此路径仍需校验服务器指纹，免填注册码。
5. 结束试用时，先在概览停止用户中心，再退出管理端。仅关闭管理窗口会保留后台中心。再次打开启动器会继续使用之前的试用数据。

并行启动器使用当前用户的 `%LOCALAPPDATA%\OpenAstronautics\AIT-Pulse-Parallel\0.7.2`，每个角色有独立的应用和 WebView2 数据。勿直接启动 Portable 子目录里的程序或执行 Installers 下的安装器来试用。直接启动会使用原产品的常规数据路径。安装器用于计划内安装或升级。试用期间不要打开看板的系统登录自启动选项。

## 管理方式与终端组合

| 方式 | 数据位置与运行条件 | 管理入口 |
| --- | --- | --- |
| Windows 用户中心 | 在用户登录期间运行，正常安装使用 %LOCALAPPDATA%\AIT-Pulse\UserServer | 用户版管理端 |
| Windows 服务 | %ProgramData%\AIT Pulse Server，需要管理员安装和维护 | 同机的服务版管理端 |
| Linux Docker | 单独持久卷 /data，每卷仅运行一个中心 | 容器内的本地命令 |
| 单机工作库 | 本机独立 SQLite，内置大厅共用这份数据 | 指挥端标题栏 |

三种中心均可组合使用桌面端和 Web 端。一个场次只由一个中心提供写入服务。断线时保留离线提示，拒绝远程写入，不会自动回退到本机库。独立工作库之间不会自动合并。计划迁移请先导出、备份并在目的端核对草稿。不要让用户中心、系统服务或多个容器共用工作目录。

## 浏览器和数据边界

| 路径 | 访问要求 | 功能 |
| --- | --- | --- |
| / | 无需登录 | 选择入口，显示大厅是否开放 |
| /control | 总指挥或协同指挥注册码 | 原指挥界面、任务编辑、导入导出、内置大厅。发布现场仍要求总指挥权限 |
| /board | 只读看板注册码 | 授权现场、显示设置和显示回报 |
| /hall | 管理员手动开放 | 公开投影，无需配对，不能写入，不计入授权终端的同步确认 |

浏览器使用分开的会话 Cookie，服务端最长保留 8 小时授权。用完请退出登录或在「终端授权」撤销。浏览器设置和导入的项目库按会话暂存，重要配置请先导出。桌面客户端保留外部模型连接和本机功能，Web 指挥仅提供本地查询，不把外部模型密钥交给服务器。

任何能访问已开放大厅的人都能看到项目数量、日期、编号、状态和时段。默认不会发出原名、单位、场地、备注、风险说明、外部序列 ID、操作者或现场原始标识。可单独允许显示大厅简称，留空时继续显示编号。开放后应复核后续新增或更新的简称。关闭、保存网络设置或重启中心会停止公开，不能撤回已经被浏览者保存的内容。

## 名称、证书与网络

默认 mDNS 名称为 pulse-01.local。Windows 初始监听本机，只有选择内网监听并重启才发布 mDNS。在同一网段用另一台终端验证名称和端口。IPv4、计算机名、mDNS 与已配置解析的企业或路由器 DNS 可访问同一 HTTPS 监听。mDNS 发布独立于首选地址，首选地址只影响向终端推荐和复制的连接信息。企业和路由器 DNS 需要管理员配置记录。软件只保存并使用名称，不会改动 DNS 服务器、路由器、防火墙或系统信任。mDNS 注册失败时概览会提示并提供 IP。若多台中心同网段运行，请分别设置唯一名称。

首次启动在数据目录生成本机自签名证书。浏览器部署前请由管理员提供客户端信任且覆盖实际访问名称的证书。停止中心后按组织流程配置 `pulse.pem` 和匹配的 `server.key`，保护目录权限。不要将密钥打包或导出到客户端。修改 DNS 名称或监听地址不会自动更换证书。重启前检查各访问名称与 IP 的证书覆盖，重启后从实际终端验证解析、HTTPS 与证书信任。更换证书后须重新核对指纹。不要跳过浏览器证书校验。请只在获准的可信网段开放所需端口。首次开放前从实际使用的终端验证 HTTPS、证书、登录、投影内容和撤权。

## Linux 容器

交付的镜像为 linux/amd64。先在独立目录执行以下命令。默认 Compose 示例只映射到 Docker 主机回环地址，使用独立命名卷，不会在宿主局域网发布服务。下文的 `pulse072` 是全新部署的示例工程名。已有部署升级时请沿用原工程名和卷，避免启动一个空中心。若宿主 8443 已被占用，请先更换映射左侧端口。

```sh
docker load -i ait-pulse-server-0.7.2-linux-amd64.tar
docker compose -p pulse072 up -d
docker compose -p pulse072 exec center python container.py health
docker compose -p pulse072 exec center python container.py status
docker compose -p pulse072 exec center python container.py issue lead Control-01
docker compose -p pulse072 exec center python container.py issue viewer Board-01
docker compose -p pulse072 exec center python container.py backup
```

其他命令包括 `issue operator NAME`、`revoke ID`、`hall on`、`hall off`、`hall alias` 和 `network dns pulse-01 pulse.example.org`。network 保存后重启。环境变量 PULSE_MODE、PULSE_LABEL、PULSE_DOMAIN、PULSE_DOMAINS、PULSE_MDNS 和 PULSE_BIND 仅用于首次初始化。容器内 status 报告容器自己的地址，桥接或端口映射环境请分发经核对的宿主地址和端口。恢复前检查备份文件名并停止写入，执行 `python container.py restore FILE --confirm`，恢复不会搬迁证书、服务配置和授权。另行保存受保护的数据卷备份。停用时用 `docker compose -p pulse072 down` 保留数据卷。

跨设备 mDNS 如需使用原生 Linux 的 [host 网络](https://docs.docker.com/engine/network/drivers/host/)，应在部署前取得网络许可，单独设计监听地址及主机防火墙，使用 network_mode: host 并去掉 ports。普通桥接端口映射不保证局域网能发现容器。更通用的容器部署方式是为主机配置企业 DNS 和匹配的证书。

### 组合接入的容器配置

Docker Compose 示例只映射到宿主回环地址，不向局域网开放端口，也不会替宿主发布可被其他设备发现的 mDNS 名称。首次初始化可使用 PULSE_MODE、PULSE_LABEL、PULSE_DOMAIN、PULSE_DOMAINS、PULSE_MDNS 和 PULSE_BIND。PULSE_DOMAINS 支持空白、逗号或分号分隔的域名；PULSE_MDNS 取 on 或 off。改变容器环境变量不会覆盖已存在于数据卷内的配置。

旧的 `network MODE LABEL DOMAIN` 命令保留，仅更新首选连接地址，并保留已有 mDNS 开关。需要一次更新多项时，向 `network-set` 的标准输入提供 JSON 对象，例如：

```sh
printf '%s' '{"mode":"dns","label":"pulse-01","domain":"pulse.example.org","domains":["pulse.example.org"],"mdns":true}' | docker compose -p pulse072 exec -T center python container.py network-set
```

保存后重启中心。先读取 status 中的当前地址、待生效状态及各名称的证书覆盖提示，再从每台终端分别验证地址解析、证书信任和配对。现有卷中的旧版 mode 配置会保留原首选地址，旧版 mDNS 模式会迁移成独立开启状态。

## 源码构建

沿用仓库的 Windows 构建说明。在 Windows CPython 3.11 x64 的打包目录补齐发现依赖，使用独立虚拟环境的 pip 和 `--target app/server-extra --only-binary=:all: --require-hashes -r deploy/requirements-win-discovery.txt`。打包前运行 node bundle.mjs 与 python -B payload.py。对依赖和校验清单做任何变动后应重新构建对应宿主。在仓库根目录生成全新的 Docker 构建上下文。

```sh
python -B deploy/prepare.py .staging/linux-context
python -m pip download --only-binary=:all: --require-hashes --platform manylinux_2_28_x86_64 --platform manylinux2014_x86_64 --python-version 3.12 --implementation cp --abi cp312 -r deploy/requirements-linux.txt -d .staging/linux-context/wheels
docker build --network=none -t ait-pulse-server:0.7.2 .staging/linux-context
```

Windows 可运行 qa/network.py、qa/field-api.py、qa/mdns-loopback.py 和 qa/web-center.py。设置 PULSE_PLAYWRIGHT 为 playwright-core 路径后会增加 Edge 临时环境界面测试。qa/server-native.cjs 接收用户中心可执行文件所在目录，qa/desktop-center.cjs 接收 Portable 根目录。均使用隔离的合成数据。测试使用独立的 HTTPS 信任环境，不能代替组织证书和真实客户端验收。


## 0.7.2 网络与访问

首选地址决定默认推荐给终端的 URL。IPv4、mDNS、企业 DNS 和路由器 DNS 各有子页和独立开关。启用 IP 与 mDNS 可同时使用两种地址。切换首选地址不会修改监听范围。关闭 IPv4 推荐不会阻止已知道 IP 的客户端访问。实际访问范围由监听地址、防火墙、终端授权和大厅权限共同决定。计算机名为兼容旧客户端保留。不同 DNS 渠道不能填写相同名称，.local 留给 mDNS。首次并行启动只监听回环，不发布局域网服务。

管理界面在更改接入范围时提示关闭免配对大厅。需要重启时请先暂停写入，保存后重启中心，并重新核对访问地址、证书名称和终端信任。修改名称不会替换已有身份或自动改写 DNS。数据备份页独立设置间隔和保留份数。已开始的备份等待周期结束后按新设置调度。

Linux 首次初始化可用 PULSE_IP、PULSE_MDNS、PULSE_DNS、PULSE_ROUTER 选择 on 或 off，配合 PULSE_MDNS_LABEL、PULSE_DNS_DOMAINS、PULSE_ROUTER_DOMAIN。PULSE_MODE 只选首选名称类型。已有数据卷使用 network-set 更新。下列示例只变更发布设置，保留监听地址和端口。

```sh
printf '%s' '{"mode":"ip","accessModes":{"ip":{"enabled":true},"mdns":{"enabled":true,"label":"pulse-01"},"dns":{"enabled":false,"domains":[]},"router":{"enabled":false,"domain":""}}}' | docker compose -p pulse072 exec -T center python container.py network-set
```

## 0.7.2 测试生命周期与数据维护

指挥端先新建草稿，再由总指挥设为现场。进行中的场次可暂停、继续、正常结束或填写原因后异常终止。结束后进入只读状态，保留在现场直到下一场测试开始。正常结束前需处理仍在运行的任务及程序。场次状态与单项任务的执行状态分别记录。Server 管理员可在“当前测试”中查看状态并执行需要确认的应急操作。

服务器用目录数据库记录场次索引、并发版本及授权之外的管理信息。每场实际开始的测试在 `sessions/<场次标识>.sqlite` 持续保存完整快照与操作时间线。正常结束或异常终止会封存这一文件。只有草稿的计划不会被误认为已经执行的场次。旧版数据单独迁移，迁移前保留原 `pulse.sqlite` 文件。授权信息位于独立的 `access.sqlite`，不会写入场次文件。

“历史档案”提供已结束场次的只读回访和导出。“导入与回访”只接受本产品兼容格式的独立 SQLite 文件，文件上限为 32 MiB。导入的副本放在 `imported/`，不替换当前现场、目录或授权。“回访”展示快照及可用的操作帧。旧版 0.6.6 单帧文件只能作为静态快照查看。导出的档案可能包含任务名称、参加单位和备注，应按项目资料管理。Windows 原生另存为仅允许写入新文件。

删除和清空需先预览范围，再确认 90 秒内有效的操作令牌。正在进行的场次和当前展示的现场受到保护。独立文件移入恢复目录，可从回收站恢复。清空历史来源及清空独立档案是两个单独的范围。“存储管理”汇总场次、导入库与回收站占用。整库恢复是另一项需要停止现场写入的操作。

整机迁移前请停服，保留完整数据目录和回收站。应用内备份的范围见下文。不要直接复制正在写入的 SQLite 主文件。使用软件提供的一致性备份或先停止中心再复制完整数据目录。旧版的单个 `pulse.sqlite` 备份不包含新增的独立场次文件。

Linux 容器内的本机管理员可以运行 `sessions` 查询列表，`session-open ID` 读取只读元信息及时间线，`session-frame ID INDEX` 按需读取某一帧。用 `session-export ID > NEW.sqlite` 导出二进制文件，`session-import < FILE.sqlite` 导入档案。 `session-preview ACTION [IDs]` 先预览删除范围，`session-delete --confirm` 或 `session-clear --confirm` 从标准输入读取一次性确认值。使用 `session-recover ID` 恢复回收档案。使用 `docker compose exec -T` 关闭伪终端，以免改变二进制传输。请勿记录或转发确认值。

## 自动备份与写入确认

自动备份在线分批复制目录库，按快照修订号重建当前场次的记录前缀。已提交的新修订继续写入现场，由后续备份覆盖。待校验和原子发布完成后才轮换旧文件。自动备份期间可以正常编辑、切换场次、查询、下载和导入。整库恢复、删除和清空档案会提示稍后重试，不会在后台延迟执行。手动备份和恢复前安全副本仍属于排他维护，请安排在低负载时段。完整备份包括目录、场次和已导入档案，回收区、授权、证书和服务配置需在停服后单独保留。

指挥端等待回执时不会自动重发修改。中心在进入写事务前检查身份、版本和请求耗时，等待达到 4 秒的远程编辑会被拒绝。已经进入事务的操作会完成提交或回滚。回执丢失时，先核对现场。在同一个窗口、同一连接和同一场次内重试相同操作会沿用原流水和原始修订号。关闭或重载窗口、切换场次、重新配对或改动输入后请先核对原操作，避免作为新任务重复录入。
