# 无手机广告运行环境验证（已撤回此路线）

用户随后明确要求直接在实体手机抓包，不继续安卓模拟器/ARM转译路线。所有测试实例已退出；ops提交b365352将本次两份AVD配置声明为不存在，并已执行删除。API35介质只作已核验的软件归档，未启动。以下保留失败样本，不能作为下一轮启动计划。

目标仍是在本 TypeScript 项目中自动领取并真实到账。这里仅记录官方客户端运行能力，不能将启动安卓、安装微信或模拟结果当成领取成功。

## 已完成的受控样本

Linux02 独立测试目录 `~/workspace/artifacts/qq-farm-no-phone-runtime-20261211/`，复用 NAS 已核验的官方 Android Emulator 37.2.12.0（build16428233）、Google APIs Android13/API33 x86_64 r17、ADB37.0.1、腾讯官方微信8.0.79。没有新建或替换农场容器、没有修改农场镜像。

临时任务使用 breaker 身份及仅任务级的 kvm 附加组，CPUQuota150%、MemoryMax3300MiB、MemorySwapMax0、RuntimeMaxSec600、Restart=no。ADB、模拟器控制和gRPC监听经实读均只在loopback；测试后模拟器PID2351219及5039/5570/5571/8559测试端口均已退出。

| 判据 | 实际值 | 结论范围 |
|---|---|---|
| Android启动 | sys.boot_completed=1，日志98.170秒完成 | 该镜像能在此宿主启动 |
| 客体ABI | ro.product.cpu.abilist=x86_64；native.bridge=0 | 此次实际设备未提供ARM64支持 |
| 微信包ABI | 从APK的lib目录读到仅arm64-v8a | 不是x86包 |
| 微信安装 | exit1，INSTALL_FAILED_NO_MATCHING_ABIS，res=-113 | 这组镜像/安装包不兼容，不重复安装 |
| 登录、游戏、领奖 | 均未尝试 | 没有无手机领取成功证据 |

逐值字段及原始证据SHA256在 `core/tests/fixtures/ad-runtime-api33-incompatible.json`。失败不推及所有安卓镜像，也不能据此断言纯协议必然不可行。官方Google Play/API35曾列为候选，随后随用户纠正撤回，未继续测试。

## 配置与供应链

两份AVD定义由ops配置项 `system/qq-farm-ad-runtime-validation` 发布；提交7ce266e新增，55b1570采纳官方模拟器重写后的空格格式及6GiB最低数据盘，106c357采纳其0600私有文件权限。没有强制覆盖未知漂移，也未建立自启服务。最终Linux02全量179项检查：same106、secret-same56、absent-ok17，漂移0。

系统依赖仅下载原始deb并解压到测试目录，没有安装进宿主系统。13份依赖各自核对APT仓库SHA512，再组成可复用介质；NAS资源 `a1f19224088a974ec055edf24b04138a38cdc6fef9c8a60be69e5eb16f9beb03`，归档SHA256 `2e157acd7b21012b9f32e2daf7cee1ebf1d4ecde987ba990db5e1e6eb120bfbc`，已SMB写入并回读校验。软件归档不是运行数据备份。

生产农场仍为865e04db，容器StartedAt仍2026-12-11T03:22:48.72968687Z。实体手机的正常领取样本另见 `20261211-ad-gift-validation.md`，不混入本环境的结果。
