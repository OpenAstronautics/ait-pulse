# 时间设置 / Time settings · 0.7.2

单机指挥端在「软件设置 → 时间设置」统一管理本机显示时区、时源、UTC 秒值、器时及累计时间。顶栏「校时」直接进入同一页的器时区域。连接中心后由中心管理授时策略，终端单独选择显示时区。看板可在显示设置的时间轴页选择，独立看板也可从连接与显示进入。Windows 用户服务器、系统服务及 Linux 中心使用同一授时逻辑。

Time settings combines the local display zone, source, UTC counter and onboard clocks. The local workspace owns time until a center is selected. For shared time, configure the center. In-app synchronization leaves the operating system clock, authentication, audit timestamps and onboard counters unchanged.

## 显示时区 / Display time zone

- 默认跟随系统，也可选择 UTC 或指定地区。时区变更立即生效，按终端角色单独保存。图表以计划日和任务时刻计算偏移，按具体日期处理夏令时。跨日用 +1d、−1d 等标记。
- Schema 1.1 沿用 UTC+08:00 计划日期与分钟数。界面支持以 UTC 或校时时区输入，文件和原始记录保持该基准。显示时区不会迁移数据、改变任务时长或改变 UTC 秒数。夏令时回拨时可能显示两次相同的本地时刻。
- Each terminal defaults to its system time zone. UTC and IANA region choices affect clock and chart labels only. Task entry accepts UTC or the configured zone. Storage and exchange retain the UTC+08:00 plan basis. DST offsets use the date of each instant.
- 器时和累计时间使用单调计时与运行检查点。退出或重启后的间隔由持久化检查点和系统时间估算。只更改 UTC 显示口径或历元时保留同步状态。
- Running counters use monotonic time. Restart recovery estimates downtime from a checkpoint and wall time. Display-only UTC settings retain the synchronization state.

| 策略 / Source | 行为 / Effect |
| --- | --- |
| 跟随主机 / Host clock | 默认设置，不发起网络授时查询。Uses the system clock without NTP queries. |
| NTP 监测 / NTP monitor | 记录偏差和往返时延，继续显示主机时间。Collects offsets and delays without applying corrections. |
| 应用内同步 / In-app sync | 采用合格样本，后续以单调时钟推算。Uses valid samples and monotonic interpolation. |

## 任务时间录入 / Task entry

任务默认录入时区可在设置里单独选择，默认跟随当前指挥端的校时时区。校时时区是本机在时间设置中选择的显示时区，NTP 样本只用于校正时刻。每次打开任务或批量排程窗口时确定时区。切换窗口内的录入选项会保留实际时刻，设置页的变更只对之后打开的窗口生效。

同一计划日有 1,440 个可用的起点，旧版计划、共享时段、拖动与键盘微调一直使用这些分钟。每个起点按所选地区的规则映射为当地日期和时分。选择日期后没有匹配项时阻止保存，有多个候选项时要求选择 UTC 时刻。时长是实际经过的分钟数，因此跨越夏令时切换时，开始和结束的当地钟面差可以与时长不同。清空开始时间保留待排语义。

The default in Time settings applies to new task and batch scheduling forms. A change within one form preserves the same instant. The configured zone is the controller's selected display zone. NTP does not supply a time zone. Choose a matching date or use automatic date matching. A skipped local time or a time outside the plan day cannot be saved. Repeated times require a matching UTC instant. Duration always measures elapsed minutes.

For a plan dated 2026-01-02, 01:15 UTC on January 2 is 06:45 in Kolkata and 09:15 on the UTC+08:00 plan. 23:55 UTC on January 1 is 07:55 on the same plan day.

## 试用步骤 / Trial

1. 在可信网络填写已获准的内部主机名或 IP 地址，可选第二个时源。先监测，再同步。Use an approved primary and optional backup on UDP port 123. Begin with monitoring. This is a basic NTP client without NTS or OS clock privileges.
2. 观察样本年龄、来源、偏差、往返和告警。超出 2 秒的跳变、双源分歧或无效回包会被隔离。A source conflict or rejected jump leaves the previous reference in use. An expired estimate remains flagged until a valid sample arrives. Default polling is 64 seconds with a 300-second holdover. The holdover must cover at least two polls.
3. 顶栏点击秒值或以键盘切换。Unix 秒与任务基准秒使用 POSIX 时间，不累计闰秒。UTC 日内秒在 UTC 零点归零。Click the seconds display to cycle Unix seconds, UTC day seconds and signed seconds from a UTC epoch. A display override lasts for the current window. Public displays receive no mission epoch.
4. 需要停用时切回跟随主机并保存。Select Host clock and save to stop polling. Source names are retained in the protected site configuration and are omitted from client responses.

## Center API and deployment

The optional capability is `site-time-v1`. Authenticated participants can read `GET /api/time`. The enabled public hall receives a reduced response from `GET /public/time`. Only local administration can change a center clock. Older centers continue to support the existing state timestamp fallback. The clock snapshot travels separately from plan revisions.

The Docker commands below assume an existing isolated Compose deployment. Submission replaces the full configuration. Missing fields revert to defaults. Keep real source addresses out of the repository.

```sh
docker compose exec -T center python container.py time
docker compose exec -T center python container.py time-set < site-time.json
```

```json
{"mode":"host","primary":"","backup":"","poll":64,"hold":300,"limit":100,"basis":"unix","epoch":"2000-01-01T00:00:00"}
```

The interval and holdover are in seconds. The warning and disagreement threshold is in milliseconds. Modes are `host`, `monitor`, `sync`. Bases are `unix`, `day`, `mission`. The UTC epoch uses whole seconds.

## Local verification

Use the packaged Python runtime with `qa/site-time.py` and `qa/site-time-center.py`. Both use a transient loopback UDP endpoint. The center test also starts an isolated TLS center and a paired client. Run `node qa/time-web.cjs` with the Playwright module set by PULSE_PLAYWRIGHT. No test requires a live site source.
