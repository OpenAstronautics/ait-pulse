# AIT Pulse 0.6.5 · 连接与恢复 / Connection recovery

## 使用

指挥端和独立看板沿用已配对中心的身份和证书指纹。只有在该版本的独立数据目录里完成过配对并选择了记住连接，重新启动客户端才会恢复该连接。新建的并行版不复制其他版本的配对资料。

- 短时取数失败会自动核对完整快照。若出现“数据可能已过期”，请等同步完成后再确认进度。
- 指挥端报“未收到保存回执”时先检查任务。原窗口中的相同内容再次提交时使用原有请求编号，防止同一写入重复执行。修改表单、切换场次或重启属于另一操作，须先核对原结果。
- 中心重启期间，打开的编辑窗口会保留输入。保存一份输入再关闭编辑窗口，随后恢复同步。撤销授权后，独立看板清空受保护内容，需要重新配对。
- 免配对大厅只读，展示公开投影，不回传授权看板的显示确认。网络、证书或权限问题须先排除。

## Operating notes

A parallel installation starts with its own empty data directories. Register each terminal separately and choose to remember the connection if automatic reconnection after relaunch is needed. Pulse retains the original pairing and certificate checks.

Wait for synchronization before confirming progress when the stale-data warning is visible. If a save is unconfirmed, check the task before resubmitting. Retrying an identical pending edit in the original form reuses its request ID. Copy unsaved input before closing an editor after a center restart. A revoked board clears protected content and requires registration again. The public hall is a read-only projection and does not acknowledge displayed revisions.

## 协议与计时

1. 新版状态读取携带 `wait=2`。支持的中心回复 `pollWait=2`。旧版客户端保留原有等待时间。新版连接旧中心时按约 1.5 至 1.7 秒的间隔读取快照，避免误杀旧版的正常长轮询。信息模板保持 1.1。
2. 新订阅等待上限 2.6 秒，桥接层的总预算为 2.45 秒。首次快照、恢复快照、心跳与显示确认的前端上限为 1.5 秒，桥接层为 1.35 秒。心跳周期 1.25 秒。心跳先发现新修订时给已在途的订阅 90 毫秒，随后唤醒取数。
3. 已经超时的条件订阅首先禁止提交，随机等待 15 至 75 毫秒后取不带 `since` 的完整快照。持续失败再逐次退避，最长约 1.39 秒。旧请求、已退役实例、晚到的重复看板确认不能替换当前有效状态。过期提示不会因单独一次心跳而取消。
4. 单次请求挂起从故障注入算起。中心重启从中心可读算起。配对看板要求当前版本已渲染且中心收到确认。5 秒为正常负载、网络可达和授权有效条件下的目标。程序冷启动、中心启动耗时、系统休眠、网络仍中断、需要重新授权或保留编辑的等待分别记录。

## Timing scope

A single stalled request is timed from injection. A center restart is timed from the first verified healthy response. Board recovery includes rendering and center acknowledgment. The five-second target assumes a reachable center, valid access and a responsive host. Startup, ongoing outages, reauthorization and user-held edits have separate timelines.
