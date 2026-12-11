# 广告礼包原项目测试（未上线）

> 12-11 官方客户端解码后的重要更正：早期探针的 IAA 字段解释错误。`result=1` 实为 `watch_failed=true`（观看失败），回包 `success` 实为 `IaaAdStatus` 状态枚举，不能据布尔true推断发奖。下列旧原始记录不改写，其 `reportSuccess` 只保留为旧解码结果，实际枚举值未保存、不可追溯补造。旧直接调试入口已强制禁用，不得重放。

目标：在本项目 TypeScript 服务与现有自动任务中完成无手机领取。外部 Go 工具仅用于早期隔离诊断，不作为最终产品或运行依赖。

无手机运行环境的独立兼容性实测见 [运行环境验证](20261211-no-phone-runtime.md)；它与下面的实体手机成功样本分别计证。

## 本轮源码与测试

新增 `core/src/services/ad-gift.ts`，直接复用本项目商城、背包、数据目录、服务端日期与 Purchase 服务。默认禁用，仅显式测试模式、账号2允许进入；没有接入 worker 自动任务或管理 API，真实领取未通过前不自动执行。

每个账号/日期使用排他持久账本；预写并 fsync 后最多发一次请求。失败、超时、回读不明都保留记录，不重放。验收需要服务端精确回包、次数1→0、普通肥礼包+5、小兔+2同时满足，单个success不能当到账。

`node --test core/tests/ad-gift.test.js`：7/7通过，直接在内存编译实际TS文件，不覆盖共享dist。覆盖默认禁用/账号隔离、报价变化、真实拒绝数据回放、假成功无库存、精确到账、坏回包/回读失败、并发一次。发现并修正：重复请求在库存读取失败时先报库存错误；现在先查既有账本，明确拒绝重发，排他创建仍保证并发安全。

判据负对照：仅在测试进程内把confirmed强行改true，相同测试3项明确失败、退出码1；原文件未修改。故拒绝/未到账不会被测试误判成功。

现有 `rare-shop.test.js`、`svip-commerce.test.js` 在本地检出版本通过21/21；这是本地旧版基线结果，**不是线上865e04db的25项结果，也不是广告领取验收**。本地分支已有生成文件改动未触碰；本轮只新增本模块、测试、脱敏证据fixture和本文。

## 已有一次真实测试

真实调用来自此前的一次性隔离测试进程（已有实验镜像），不是本新增TS模块的生产执行。仅账号2，主号未重启，未挂载生产数据/开放端口/启动挂机任务；测试后账号2已恢复在线，生产镜像仍为已验收865e04db。

结果：Purchase返回1000020，次数1→1，80001为0→0、6011为10→10，未到账。脱敏原始结果逐值保存为 `core/tests/fixtures/ad-gift-1059-rejection.json`；原私有账本 `~/.local/state/qq-farm-operations/adgift-2-attempt.json` 保留，不重新领取。原项目debug注释把1000020解释为参数问题，但没有本礼包的完整成功协议，不能据此声称确切缺少哪个字段，也不能断言永久无法支持。

当前仍缺：礼包1059专属的广告确认/领奖成功链路。原始普通Purchase已被真实测试否定；不能靠删除ad_only门禁、伪造完成上报或mock宣称打通。后续取得成功链路并验证真实入账后，才接入自动任务、完成新旧版本集成测试及正常发布；本轮未构建或部署镜像。

## 当前生产容器内直接调试

按用户要求，改为 `docker exec -i qq-farm-bot node -e …`，直接复用当前容器 `/app/core/dist` 的商城、proto与网络模块；不新建容器、不修改运行代码、不构建/部署镜像。仅账号2暂时停原连接，独立调试进程使用tmp数据、无worker自动任务，finally恢复原连接并核在线；每种测试有独立排他日账本，不重放。凭据只经stdin，广告token不写输出。工具为本仓库 `core/tests/ad-gift-container-debug.cjs`，不是产品运行依赖。

上游 `main` 已fetch到 `57975afbd8224f05d846e1f78c8167bcec5c2a26`；与线上865e04db的proto、mall、commerce、rare-shop文件没有差异。这里只更新了Git对象，未覆盖本地旧分支的共享未提交生成文件。

四项实际结果保存在 `core/tests/fixtures/ad-gift-container-results.json`（每项附私有原始结果SHA256）：

| 实际测试 | 服务端结果 | 次数与库存 |
|---|---|---|
| 新鲜目录实读广告位10003，RequestAd | 签发token与ad_unit，extra为空 | 次数1→1，普通肥0→0，小兔10→10 |
| RequestAd后发送现有客户端协议ReportAd(result=1) | success=true | 同上，未到账；没有实际播放视频，不把客户端上报当广告平台回执 |
| 上报成功、恢复连接后单独Purchase | 1000020 | 同上，未到账 |
| 同一游戏连接内RequestAd→ReportAd→Purchase | ReportAd success=true，Purchase 1000020 | 同上，未到账；排除仅因重新登录丢上下文导致本次失败 |

后两次改变了有依据的前置条件，不是超时/未知结果自动重放。均没有重复扣资源或把success冒充发奖；账号2每次最终online。上述参数组合已被真实测试否定，停止盲试result/scene/字段。仍需要1059成功客户端流程/广告平台确认链路的专属证据；仅凭现有结果不能宣称服务器确切缺少哪个字段，也不能宣称无手机方案已经打通。

## 官方客户端协议证据与更正

从 M5 的本游戏独立缓存取得官方 WX v88 包，私有原始包、解包及离线分析保存在 `~/workspace/artifacts/qq-farm-ad-research-20261211/official-m5-v88/`。官方业务代码经过混淆；离线恢复其字符串字典后，注册2134个模块，定位 `AdControl.ts`、`iaapb.ts`、`WxPlatformUtil.ts`、`RechargeGiftUI.ts`。官方完整源码与资源解码材料不提交公开仓库。

已核事实（来源是官方代码，不是实际成功领取）：

- 广告礼包界面调用 `AdControl.showAd(adId)`，不调用普通商城Purchase；继续猜Purchase参数不是正确方向。
- `RequestAdRequest`：field1 `int64 ad_id`、field2 `bool ssv`。WX客户端传false；原scene=0虽碰巧同wire，语义错误。
- `RequestAdReply`：field1 ad_token、2 schema、3 custom_data、4 status、5 qq_from、6 wx_ad_unit_id。旧extra实际是schema，旧ad_unit实际是custom_data，不能据旧标签断言广告位已读到。
- 微信平台用 `wx_ad_unit_id` 创建真实激励视频实例，调用 `setServerSideVerificationData({customData: custom_data})` 后播放；onClose的isEnded经取反写入watch_failed。
- `ReportAdRequest`：field1 `string ad_token`、field2 `bool watch_failed`。`true`表示失败，完成路径是`false`，原先“1=看完”的推测作废。
- `ReportAdReply` field1是状态枚举：0 UNKNOWN、1 PENDING、2 REWARDED、3 EXPIRED、4 LIMIT_REACHED。旧bool解码会把1/2/3/4都变true，因此旧reportSuccess不能证明已发奖，也不能从旧记录反推精确状态。

原项目 `iaapb.proto` 已据此修正；原有调用辅助函数同步使用正确字段，只接受REWARDED确认，不再把PENDING当成功。生产容器代码未改、未发布，线上既有禁用策略保持。

`iaa-official-wire.json` 的19组wire样本由恢复后的**官方编码器实际执行**生成，输入明确为合成的非凭据数据，包含布尔值、完整回包、127/128/256长度边界和全部状态；附原包/模块SHA256。`node --test core/tests/iaa-official-contract.test.js core/tests/rare-shop.test.js` **29/29通过**。稀有商店服务从实际修改的TS源码在内存编译，未覆盖共享dist。负对照明确证明旧bool解码把PENDING读成true，新判据拒绝它。

官方正常领取与库存证据见下节；无手机环境的真实可行执行路径、原生自动任务集成和上线验收仍未完成。离线证据不能替代这些步骤。

## 官方客户端真实成功样本（12-11 13:02–13:07 SGT）

账号2在机器人侧核对为0x7c00、Lv51，先读目录/背包，再明确停止账号2并核主号在线；手机正常微信游戏界面也核对了同名同等级。官方礼包界面显示普通化肥1小时×5、小兔子×2、剩余1/1。点击正常广告按钮后进入真实试玩广告，等待超过30秒，广告显示“已获得奖励”，正常关闭后游戏弹出对应两项奖励，礼包变为0/1。没有工具侧Purchase或伪造SDK完成回调。

服务器回读：小兔子10→12，礼包bought0→1、remaining1→0。读取独立进程的停止态账号检查未通过，进程未发送游戏RPC便进入既定finally恢复；因此没有拿到机器人自动开包前的化肥库存快照。恢复后的已有仓库日志在05:06:18.798Z明确记录“自动使用化肥类道具x5[化肥(1小时)x5]”。这证明五份化肥已进入既有自动使用路径，不能冒充“背包80001直接0→5”的实测。

脱敏字段、时间与私有证据SHA256在`core/tests/fixtures/ad-gift-official-success.json`。截图/原始背包只留本机受限目录，不提交公开仓库；本次没有抓到成功IAA原始网络回包，其字段契约仍来自前节独立的官方编码器证据。账号2已恢复，主号保持在线，容器StartedAt仍03:22:48.72968687Z、镜像865e04db未变。本次是研发用官方客户端参考样本，**不是无手机实现完成**；当天账号2礼包次数已用尽，不重复领取。

## 实体手机抓包续验（12-11 14时段 SGT）

按用户纠正停止模拟器路线，改用现有实体手机USB ADB。用户明确同意本次抓包临时Shell Root；通过官方Magisk31.1管理器授予有截止时间的权限，只在已核实的账号2农场进程观察目标游戏网关的TLS读写，没有启动Frida服务监听端口。原始流包含游戏及广告凭据，仅存私有目录，不提交原始帧或token。离线按WebSocket帧拆分、Gate protobuf解码，客户端body再由本项目WX TSDK解密。

已取得一次真实稀有商店免费广告的RequestAd请求及回包：`ad_id=10002`、`ssv=false`；回包errorCode0、status1（PENDING），ad_token/custom_data/wx_ad_unit_id均非空。广告正常播放并显示“已获得奖励”；正常关闭后四个货位实际从蝴蝶兰/狗尾草/艾草/哈哈南瓜换为黄金果/凤仙花/青梅/帝王血，免费广告刷新按钮禁用。没有点击右侧30钻石刷新，也没有购买种子。这是10002的官方客户端样本，不能冒充1059礼包或无手机领取。

本轮仍有明确证据缺口：首次300秒采集在广告关闭前结束；补接的关闭阶段采集没有获得数据，后续独立采集能再次解码真实ShopInfo及Heartbeat，但没有追回ReportAd。重接采集为什么未获得关闭阶段流量尚未确认。因此**没有完整的成功RequestAd→ReportAd请求/回包证据**，不能据界面成功推定ReportAd返回REWARDED，更不能将PENDING当发奖。

收尾已退出手机游戏，账号2恢复connected=true、名称0x7c00，主号保持connected=true。Shell授权恢复拒绝（policy1/until0/logging1/notification1，随后su返回Permission denied）；本次安装的管理器、注入工具及两个脚本已删除，原有Frida文件未改。生产镜像仍865e04db、StartedAt仍03:22:48.72968687Z、health=healthy。

恢复后只读核五类商城：只有1059广告礼包，sold_out、remaining0，奖励仍80001×5与6011×2。10002本次免费刷新也已使用，不能重复消费今日额度。私有证据在`~/workspace/artifacts/qq-farm-ad-research-20261211/phone-capture/`和`~/.local/state/qq-farm-operations/device-validation/`。原型ad-gift.ts仍是未接入任务的旧Purchase验证器，不是可上线领取实现；不得据其模拟成功测试宣称本功能已完成。
