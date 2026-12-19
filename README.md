<p align="center"><img src="assets/tangli-icon.png" width="72" alt="塘里图标"></p>
<h1 align="center">塘里 · 本地定制版</h1>
<p align="center"><strong>在 Windows 桌面养一池鱼，看荷花开落，听雨落水面。</strong></p>

> **关于本仓库 · 原作者致谢**
>
> 本仓库是 **[devin2255/tangli](https://github.com/devin2255/tangli)** 的**本地定制升级版**。原项目由 **devin2255** 创作并开源，原始代码版权归原作者所有，遵循 MIT License（见 [LICENSE](LICENSE)）。**衷心感谢原作者 devin2255** 提供如此出色的桌面池塘应用与持续维护；本仓库的所有功能升级与修改，都是在原作者工作的基础上进行的。
>
> 本定制版并非原作者官方仓库。下文所有功能、修复与调整，均为在原作 v1.4.0 基线之上叠加的升级与修改。原版功能介绍、下载与更新说明请以[原作者仓库](https://github.com/devin2255/tangli)为准。

## 下载

- **本机定制版 v1.4.21（Windows x64）**：[安装版 Setup.exe](https://github.com/djl1359/tangli/releases/latest/download/Tangli-v1.4.21-Setup.exe) · [便携版 Windows-x64.exe](https://github.com/djl1359/tangli/releases/latest/download/Tangli-v1.4.21-Windows-x64.exe) · [原版升级补丁](https://github.com/djl1359/tangli/releases/latest/download/Tangli-v1.4.21-OriginalPatch.zip) · [原版→定制升级安装版](https://github.com/djl1359/tangli/releases/latest/download/Tangli-v1.4.21-OriginalUpgrade-Setup.exe) · [定制版增量升级安装版](https://github.com/djl1359/tangli/releases/latest/download/Tangli-v1.4.21-CustomUpgrade-Setup.exe) · [所有版本](https://github.com/djl1359/tangli/releases)
- **原作者官方版 v1.4.0**：[安装版](https://github.com/devin2255/tangli/releases/download/v1.4.0/Tangli-v1.4.0-Setup.exe) · [便携版](https://github.com/devin2255/tangli/releases/download/v1.4.0/Tangli-v1.4.0-Windows-x64.exe) · [更新说明](https://github.com/devin2255/tangli/releases/tag/v1.4.0)

定制版安装文件未做代码签名，首次运行可能触发 Windows SmartScreen 提示，请选择保留并运行。`SHA256SUMS.txt` 随每个 Release 提供，可用于校验下载文件。

> **自 v1.4.19 起已提供**：每个 Release 额外提供两个**安装版升级包**（NSIS exe，双击即可升级，自带卸载回退，支持 `/S` 静默）：`Tangli-v<版本>-OriginalUpgrade-Setup.exe` 把官方原版安装版升级为定制版，`Tangli-v<版本>-CustomUpgrade-Setup.exe` 把已有定制版增量升级到新版。原有的 zip 补丁继续保留作兼容。校验见 `SHA256SUMS-Upgrade-v<版本>.txt`。

> **更新中心**：托盘右键「检查更新（原版 / 定制版）」打开无边框美化窗口（自绘可拖动标题栏），显示四行版本；其中「当前版本（定制版）」「当前原版版本」读本地，两行「最新版本」只读网络（查询失败显示 `—` 并提示）。点击带 ↻ 的定制版最新版本号即可自动下载并静默安装（校验 SHA-256 后结束占用进程、`/S` 静默安装、自动重开最新版，保留池塘设置）；「原版完整说明 / 定制版完整说明」分别打开各自仓库最新 Release 说明。**当「原版最新版本」高于「当前原版版本」时**，窗口额外提供「升级原版基础到 v<版本>」按钮：源码版下载官方新版源码做三方合并（自动备份、校验 6 项定制功能指纹、失败自动回退）；安装版则下载并静默安装已合并新原版基础的定制版升级包（仅替换程序文件，升级前自动备份，保留全部定制功能与个人数据）。两者都不是安装原版 Setup.exe 覆盖。详见[版本说明与链接.md](版本说明与链接.md)第〇节与[本地定制说明.md](本地定制说明.md)。

> **消息走马灯提醒（v1.4.15 可设置）**：系统/微信/QQ 新消息，以及双击隐藏桌面图标时，在桌面第二行附近以 1/3 屏宽走马灯滚动提示。托盘「走马灯消息设置」或「池塘设置 → 消息提醒」可配置总开关、提醒的消息类型（微信 / QQ / 系统通知 / 桌面操作）、滚动速度（慢 / 正常 / 快）与滚动次数（1–10 次），即时生效并记住；仅显示来源与短提示，不展示消息正文。
>
> **微信消息检测（A+B 分层，v1.4.16 新增）**：微信 4.x 消息不进系统通知中心，改用任务栏图标闪烁检测（A 层，默认开启）触发走马灯；可选的 B 层在收到消息后按需用 UI Automation 读取会话名与未读数（默认关闭，需临时启用微信无障碍接口，有风险，设置中已标注）。池塘设置现为「鱼群与 Pond / 外观 / 消息提醒」三选项卡布局，无滚动条。详见[本地定制说明.md](本地定制说明.md)。

![塘里实际运行画面，雨点落在夏日池塘上，鱼群穿过荷叶间的水面](docs/screenshots/summer-rain.webp)

---

# 本地定制说明

## 原作者与项目来源

本项目基于 **devin2255** 开源的 [塘里（devin2255/tangli）](https://github.com/devin2255/tangli) 构建。**衷心感谢原作者 devin2255** 创作并持续维护这一桌面池塘应用。原项目的原创源代码采用 MIT License，版权归原作者所有（见 [LICENSE](LICENSE)）。

本仓库是**在原作者源码基础上的本地定制升级版**，并非原作者官方仓库。下文所有功能、修复与调整，均是在原作 v1.4.0 基线之上叠加的升级与修改；官方基线通过三方合并保留，本地修改独立记录与同步。原版功能介绍、下载与更新说明请以原作者仓库为准。

## 官方 v1.4.0 源码升级（保留本地定制）

2026-12-08 已将官方基线从 **v1.3.0** 升级到 **v1.4.0**，本机版本对齐为 **1.4.0**。升级采用三方合并，0 冲突；升级时 14 个本地修改文件、29 个本地新增文件全部保留，本机缺失 0 个。版本对齐后 `status` 显示 12 个修改、29 个新增、0 缺失（`package.json` / `package-lock.json` 与官方版本一致，不再计入修改）。

- 官方 v1.4.0 新功能全部带入：自绘鱼署名留言与鱼卡送鱼、粘贴消息收鱼（在线短链 30 天、离线长链与 `.tanglifish` 文件）、冬季六角雪花与夜雪、托盘「当前版本 · 更新说明」（v1.4.21 起更名为「关于」）。
- 本地定制（桌面双击隐藏图标、拖动人物到荷叶、随音乐多鱼跃水、14 套双人互动与互动设置、美女形象三套外观及入水变鱼人、版本自动提升、双版本号显示）均保留。
- 升级前自动备份：`.local-sync/backups/pre-sync-20261208-083913`；报告：`.local-sync/previews/sync-20261208-083905/upgrade-report.md`。
- 验证：定向测试 41/41 通过；完整套件 **176/176 全部通过**（含目录监听与 Electron 画布烟测）。

## 蝴蝶朝向跟随实际飞行方向

- **诊断**：蝴蝶原先直接用游走角 `b.a` 作为 canvas 旋转角，但移动向量是 `(cos(a), sin(a) * 0.22)`，再叠加拍翅升降与风力。虫体头部在绘制坐标系中指向局部 `-Y`，`rotate(a)` 后与真实位移方向不一致，因此出现横着飞甚至倒着飞。
- **修正**：新增纯函数模块 `web/butterfly-flight.js`，从实际位移反推绘制角 `atan2(vx, -vy)`；`updateButterflies()` 用实际位移（含风力、拍翅与边界钳制）更新 `b.heading`，用最短弧平滑转向，并在偏差超过 45° 时直接吸附到运动方向，保证不横飞、不倒退；屏幕环绕跳转的那一帧不更新朝向。虫体与水面投影统一使用该朝向。
- **验证**：新增 `test/butterfly-flight.test.cjs`（四方向、跨 ±π 转向、风力反向、45° 上限）；`tools/butterfly-render-smoke.cjs` 与 `test/butterfly-render.test.cjs` 增加右/左/上/下/风力反向五种真实位移场景，实测头部与位移夹角余弦均为 1、叉积约 0。版本随指纹提升到 `1.4.11`。

## 动物数量随季节、温度与地理位置变化

- **依据**：季节权重来自 `PondSeasons`（已按城市纬度区分南北半球），实时温度来自天气接口，纬度用于划分热带、亚热带、温带、寒带气候背景；天气作为次要修正（雨天青蛙更活跃，蝴蝶与蜻蜓减少）。
- **规则**：新增纯函数模块 `web/pond-wildlife.js`。蝴蝶上限 6、蜻蜓 3、青蛙 4、乌龟 5；温带盛夏满员，温带零下冬季全部为 0，夏季寒潮同样为 0；热带暖冬仍保留约 3 只蝴蝶、2 只蜻蜓、2 只青蛙、3 只乌龟。鱼类数量保持用户配置不变，仅按环境把活跃度与音乐跃水频率压低到 0.15–1.0。
- **实现**：`web/pond.js` 每帧更新 `wildlife` 目标，`activeAnimals()` 只显示目标数量内的动物；缩短青蛙数量时释放其荷叶占位，避免隐形青蛙占座；蜻蜓透明度改由环境活跃度驱动。
- **验证**：新增 `test/pond-wildlife.test.cjs`（气候带、四季、寒潮、热带暖冬、雨天、缺失温度）；渲染烟测实测温带冬季/夏季寒潮全为 0、热带暖冬有昆虫与青蛙、温带夏季满员，且可见数量与目标一致。版本随指纹提升到 `1.4.12`。

## 时间字体扩充为图片中的液晶数字样式

- **来源**：用户提供的液晶数字样张图（标题「27 款液晶数字英文」）中可清晰分辨的 6 类风格，全部实现为可选时间字体。
- **新增 6 款**：`lcd-bold` 粗体斜角实心段、`lcd-outline` 空心线框段、`lcd-thin` 细线七段、`lcd-wide` 倾斜宽段、`lcd-dot-square` 方点阵、`lcd-dot-round` 圆点阵；连同原 `seg7` 共 7 种逐字绘制字形，另保留 mono/雅黑/宋体/黑体/无衬线 5 种系统字体，共 12 项。
- **实现**：`web/pond.js` 新增 `DOT_FONT` 5×7 点阵字模、`bevelSegmentPath()` 六边形斜切段、`drawDotGlyph()` 点阵绘制；`drawSeg7Glyph()` 增加 `style` 参数统一分发；`web/pond-clock.js` 新增 `GLYPH_FONTS`/`isGlyphFont()`，`drawFloorClock` 据此在逐字绘制与系统字体文本间切换。设置窗口字体下拉由 `api.FONTS` 动态生成，自动包含新样式。
- **验证**：`tools/clock-render-smoke.cjs` 实测 7 种字形亮像素梯度（细线 1482 < 圆点阵 1964 < 方点阵 3146 < 空心 3869 < 七段 4989 < 粗体 7087 < 宽段 7872），硬件与软件渲染均通过；`test/pond-clock.test.cjs` 与 `test/clock-render.test.cjs` 扩充断言。版本提升到 `1.4.10`。

## 数码管长度可调、时间字体可选

- **数字长度可调**：`web/pond-clock.js` 新增 `bitan.clock.size`（`MIN_SIZE=60`、`MAX_SIZE=180`、默认 `100`，即百分比），`drawFloorClock` 按 `size/100` 等比缩放数码管数字的宽、高、笔画、间距与辉光；尺寸变化即时生效并记住。
- **时间字体可选**：新增 `bitan.clock.font`（默认 `seg7` 七段数码管）与 `FONTS` 列表（七段数码管、等宽数字、微软雅黑、宋体、黑体、无衬线），`writeStyle()` 独立写入尺寸与字体，`fontStack()/isSeg7()` 辅助绘制端选择字形。非数码管字体用对应 CSS 字体栈直接绘制 HH:MM:SS，并按画布宽度限幅避免溢出；颜色、亮度、辉光与每秒刷新保持不变。
- **设置窗口**：「池塘设置 → 水底时钟」新增「数字长度」滑块（60%–180%）与「字体」下拉，回填、即时应用、storage 跨窗口同步；「恢复默认」同时复位颜色、亮度、长度与字体。
- **验证**：`test/pond-clock.test.cjs` 扩到 12/12（尺寸钳制、字体持久化与回退、未知字体忽略、复位）；`tools/clock-render-smoke.cjs` 与 `test/clock-render.test.cjs` 增加大/小尺寸像素数与字体渲染断言，硬件与软件渲染均通过。版本提升到 `1.4.9`。

## 蝴蝶鲜艳不淡化、水底时钟改为晶体管数码管并可设置

- **蝴蝶鲜艳不淡化**：`web/pond.js` 的 `drawButterfly` 去掉了季节权重与天气（雪/雨）造成的不透明度衰减（原先冬季仅 0.02、雪天 0.05，几乎隐藏），蝴蝶在四季与各种天气下均满不透明度鲜艳显示；提亮了 admiral 翅色（底 `#332723`、红 `#e85c3c`）。水面投影 `drawButterflyShadow` 也固定为 0.22。
- **晶体管数码管时钟**：`drawFloorClock` 的时间（含秒）改用七段数码管（LED/晶体管）绘制，熄灭段以 10% 亮度显示轮廓，点亮段带同色辉光；日期行沿用等宽字体。仍是每秒刷新、跟随所选城市时区、仅池畔小记隐藏时显示。
- **时钟颜色与亮度可设置**：`web/pond-clock.js` 新增 `readSkin/writeSkin/resetSkin` 与预设色板（晶体管绿 `#7dffb2` 默认、琥珀橙、冰蓝、朱红、雪白、墨绿），默认亮度 85%；`index.html` 池塘设置窗口新增「水底时钟」分组（预设色板＋自定义取色器＋亮度滑块＋恢复默认），`ui.js` 负责回填、即时应用与 storage 跨窗口同步，绘制端缓存颜色仅在配置变化时重解析。
- **验证**：新增 `tools/clock-render-smoke.cjs` 与 `test/clock-render.test.cjs`（真实 canvas 验证数码管点亮与颜色/亮度随配置变化），`test/clock-render.test.cjs` 通过；`test/butterfly-render.test.cjs` 增加冬季雪天仍满不透明（alpha≥250）断言并通过；`test/pond-clock.test.cjs` 9/9。版本随指纹提升到 `1.4.8`。

## 蝴蝶改为在水面以上飞

- **诊断**：蝴蝶确实存在（6 只，`wingKinds` 驱动），生成、更新、绘制代码与官方 v1.4.0 基线完全一致，本地并未把它"设置到水里"。但画面几乎被水域全覆盖（WATER 多边形覆盖 2%–98%），蝴蝶绘制在最上层却缺乏飞行高度表现，视觉上像贴在水面/在水里游。
- **修正**：蝴蝶生成时增加 `altitude`（飞行高度 18/24/30px，由索引计算，不改变原有随机序列）；`web/pond.js` 的 `drawButterfly` 先在水面点 `(b.x, b.y)` 绘制压扁的半透明翅膀投影（`drawButterflyShadow`，透明度随季节衰减），再将本体绘制在投影上方 `altitude` 像素处，明确呈现"飞在水面以上"。原有运动边界不变。
- **验证**：新增 `tools/butterfly-render-smoke.cjs`（Electron 真实 canvas 像素探针）与 `test/butterfly-render.test.cjs`；硬件/软件两种渲染下均验证本体在 y=222–247（空中）、投影在 y=258–264（水面 y=260），两者间隔 ≥6px。版本随指纹提升到 `1.4.7`。

## 透明度 0–100 与隐藏时的水底时钟

- **透明度范围**：池畔小记外观的不透明度滑块由 20%–100% 扩展为 **0%–100%**，可设为完全透明。修复了 `journal-skin.js` 的 `read()`：当透明度未存储时 `Number(null)` 会被误判为 0，导致首次启动默认全透明；现显式排除空值，默认仍为 81%。
- **水底时钟**：池畔小记隐藏后，池塘正中央水底显示两行浅色文字——第一行为日期（年/月/日＋星期），第二行为含秒时间（`HH:MM:SS`）。
  - 时区跟随所选城市（`Pond` 的 `state.tz`），与池畔小记面板时钟一致；每秒刷新一次，而非逐帧重算。
  - 实现：`web/pond-clock.js` 提供隐藏状态读取（优先实时 `pondJournal.hidden()`，回退 localStorage）与时区格式化；`web/pond.js` 在 `drawScene` 的水底层（季节水色之后）绘制，位于鱼与荷叶之下。隐藏状态切换即时生效。
  - 测试：`test/pond-clock.test.cjs` 5/5、`test/journal-skin.test.cjs` 6/6 通过；版本随指纹提升到 `1.4.6`。

## 池畔小记自定义颜色与透明度

右上角「池畔小记」面板的背景原先固定为米白 `rgba(248,247,238,.81)`。现可在「池塘设置」窗口自定义：

- **入口**：池畔小记 →「池塘设置」→「池畔小记外观」分组。
- **颜色**：6 个预设色板（米白/竹青/藕粉/天青/杏黄/浅灰）＋自定义取色器，即时生效。
- **透明度**：不透明度滑块 20%–100%（数值越小越透明），拖动即时生效。
- **持久化**：设置写入 `bitan.journal.skin.color` / `bitan.journal.skin.opacity`，重启保留，并通过 `storage` 事件跨窗口同步；「恢复默认」按钮还原为米白 81%。
- **实现**：`web/journal-skin.js` 把颜色拆成 `--journal-bg-r/g/b/a` 四个 CSS 变量写到 `#journal` 内联样式，`web/style.css` 的 `.journal` 背景读取这些变量（低电量模式同样遵循，仅关闭毛玻璃）。
- 测试：`test/journal-skin.test.cjs` 6/6 通过；版本随指纹提升到 `1.4.5`。

## 美女被打与游向荷叶改用音乐表演动作

第二位好兄弟的美女形象此前被打时用受击关节图、游向另一荷叶时用普通游泳图集。现统一为音乐表演的动作：

- **被打入水**：`web/boss-character.js` 的 `drawTop` 中，beauty 的 whip/fall 复用音乐 dive（8 帧入水图集 `friend-beauty-<外观>-reaction-v1.png`），末段渐变到美人鱼。
- **游向荷叶**：`drawWater` 普通 swim 阶段改用 `drawMermaid`（与音乐 toCenter 相同的美人鱼划水姿态），失败时回退到游泳图集；同步推进舞步时钟，上岸时从美人鱼渐变到攀爬动作，避免姿态跳变。
- 测试：`test/friend-outfit.test.cjs` 新增两项断言（被打用 dive 图集、游泳用美人鱼姿态），14/14 通过。版本随指纹提升到 `1.4.4`。

## 美女入水改为美人鱼仰泳

美女（第二位好兄弟女性形象）掉入水中游泳时，原先用俯视背面的蛙泳图集。现改为面朝上的仰泳：可见脸部、贝壳上衣正面与长发，单尾干单尾鳍摆动，八帧手臂交替划水循环。

- `web/friend-beauty-merfolk-swim-cycle-v1.png`：用 imagegen 生成 4×2 仰泳图集，经双背景色评分 + 连通域抠图去除棋盘格背景，等比重排到 1536×768（每格 384×384），并清理脸部周围残留。
- `web/friend-beauty-merfolk-swim-v1.png`：备用单张游泳图同步替换为仰泳侧展姿态，避免图集未就绪时回退到背视蛙泳。
- 休闲与泳装外观入水后同样切换为这套鱼人仰泳素材；版本随指纹提升到 `1.4.3`。
- 原俯视蛙泳素材备份：`.local-sync/backups/merfolk-breaststroke-atlas-v1.4.2.png`、`merfolk-swim-prone-v1.4.2.png`，可随时回退。

## 鱼人蛙泳图集修复

`web/friend-beauty-merfolk-swim-cycle-v1.png` 第二行第二列原生成结果把鱼尾画成左右两条独立尾巴、各带尾鳍、中间呈大 V 形断裂，不符合单尾干单尾鳍结构。已保留该帧上半身，用第二行第三列的正常单尾替换髋部以下部分，并在腰部做羽化过渡。修复后八帧循环协调，版本随指纹自动提升到 `1.4.2`。

## 测试环境稳定性修复

完整测试套件并发运行时曾有两项失败，现已修复：

- **本地索引助手超时**：`/dock/native.js` 的超时错误现在带上具体命令名；`dock/index-worker.js` 的请求超时从 8 秒放宽到 20 秒，`test/dock.test.cjs` 的索引助手超时与轮询上限同步提高，并保留 UI 命令原有的 3 秒默认值。实测助手本身响应正常（540 行写入约 0.5 秒），失败源于并发测试负载。
- **Electron 画布烟测**：当前环境注入了 `ELECTRON_RUN_AS_NODE=1`，会让 Electron 以 Node 模式启动，导致烟测脚本中 `app` 为 `undefined`。`test/season-render.test.cjs` 启动子进程时显式清除该变量；同时放宽并发负载下的启动超时（单次 100 秒，用例 240 秒）。

验证：完整套件 **176/176 全部通过**，无跳过、无取消。

## 桌面双击切换系统图标

在本地版本中，将鱼塘铺到桌面（按 `F11`）后：

- **双击桌面空白处**（避开图标和 Dock 控件）→ 隐藏 Windows 桌面图标（此电脑、网络、回收站等快捷方式）。
- **再次双击桌面空白处** → 恢复显示桌面图标。

行为约束：

- 双击图标本身不会触发切换，保留系统原有的"打开图标"行为。
- 点击/拖拽桌面空白处投喂、Dock 控件交互均不受影响。
- 退出桌面模式或关闭应用时，若图标由本功能隐藏，会自动恢复显示，避免桌面图标"消失"。
- 图标显隐状态仅在当前桌面会话中有效，不写入系统设置。

实现位置：

- `desk-input.cs`：`TrackDesktopDoubleClick`（双击检测）、`ToggleDesktopIcons` / `RestoreDesktopIcons`（图标切换与恢复）。
- `main.js`：`stopDeskInput()` 在终止桌面输入助手前发送 `restore-icons` 协议命令。

## 拖动人物到荷叶

在本地版本中，可以用鼠标把池塘里的人物（小满、青团等）拖到任意空闲荷叶上：

- **按住人物并拖动** → 人物跟随鼠标移动。
- **松开鼠标**：
  - 落在某片荷叶上（或荷叶附近）→ 人物坐到该荷叶上，并激起一圈水花。
  - 落在水面/无可用荷叶处 → 人物回到原荷叶。
  - 只是单击人物（未拖动）→ 保留原有的"拍一下、翻身游回"互动，不受影响。

行为约束：

- 只能落到空闲荷叶：被其他人物或青蛙占用、尺寸过小、半透明（季节变化）的荷叶不会被选中。
- 拖动过程中人物不会被表演动画或自动换荷叶逻辑打断；音乐表演时也可拖动。
- 两个人物可分别拖到不同荷叶；若彼此位置冲突会自动避开。
- 窗口模式与桌面壁纸模式（`F11`）均支持拖动。桌面模式下即便系统图标可见，人物也能被拖动。

实现位置：

- `web/pond.js`：`performerHitTest` / `beginPerformerDrag` / `movePerformerDrag` / `dropLeafFor` / `finishPerformerDrag` / `reportPerformerDragRegions`，以及 `setBossHostPosition` 的拖拽分支。
- `preload.js`：通过 `pondDeskBridge.setDragRegions` 把人物位置并入桌面可拖拽控件区域，使 `desk-input.cs` 对人物路由完整的 down/move/up 事件。

## 第二位好兄弟切换为美女形象

「池塘设置 → 鱼群设置 → 第二位好兄弟的形象」在原有的「黑背心裤衩」「东北大花袄＋裤衩」之外，新增第三个选项「美女形象」：

- 选择后立即生效，并写入 `localStorage`（`bitan.friend.outfit = beauty`），下次启动自动恢复；第一位好兄弟不受此选项影响。
- 美女形象覆盖荷叶休息、普通游泳、八帧蛙泳、入水、受击和音乐表演全部动作。休息造型为优雅端坐、手搭交叉腿的姿态。
- 选中美女形象后，下方「美女形象外观」提供三套完整外观：**鱼人外观**（青碧鱼尾与贝壳上衣）、**泳装外观**（藏蓝连体泳衣）、**休闲外观**（亚麻衬衫／牛仔短裤）。每套外观都包含上述全部动作，切换写入 `bitan.friend.beautyStyle = fish | swim | casual`，默认 `casual`。
- 休闲与泳装外观在荷叶上保持各自造型；**入水过程中逐渐变为鱼人外观**，游泳、音乐表演与返程都使用青碧鱼尾造型，爬回荷叶时再恢复原外观。
- 全部素材均为透明背景 PNG，与拖动到荷叶、点击互动、音乐跃水等功能兼容；任一素材加载失败会自动回退到切换前的形象或外观。

实现位置：

- `web/boss-character.js`：`loadBeautyImages()` / `setBeautyStyle()` 按外观前缀加载整套素材，`setOutfit("beauty")` 使用当前外观；休闲与泳装外观同时预载鱼人素材，入水后由 `waterImages` 接管游泳与表演绘制，上岸后恢复原外观。
- `web/index.html` / `web/ui.js`：设置面板新增形象单选项与外观单选项；外观仅在美女形象下显示，并提供「正在准备外观…」状态提示。
- `web/friend-beauty-*.png`：原始 6 张素材，以及鱼人、泳装、休闲三套各 6 张（休息、单帧游泳、八帧蛙泳图集、入水图集、受击关节素材、表演图），共 24 张。原始八帧蛙泳图集已单独细化抠图：按双色棋盘底分色、连通域保留八个人物并去除背景杂点，再按前景/背景混色反解透明度，避免深色格残留、白边和手指被裁切。
- `test/friend-outfit.test.cjs`：新增美女形象切换/重启恢复、三套外观切换、提前选择外观、加载失败回退，以及第一位好兄弟拒绝该选项的测试。

## 随音乐跃出水面

播放音乐时，鱼群中会不时有多条鱼跃出水面，随后落回水中：

- 触发依据是系统音乐的内部节拍事件（BPM、节拍强度、置信度）。强拍与每两拍触发一次；节拍置信度不足时，按音乐能量做低频兜底，约每 4～5 秒一次。
- 每次触发会跃起一小群鱼：强拍 4 条、中等强度 3 条、弱拍 2 条，它们的高度和滞空时间各不相同，因此起落自然错开。组内两条鱼不会重复，同一条鱼至少间隔 5 秒才会再次跃起。
- 跃起高度随节拍强度变化；出水与入水各激起一圈涟漪和水花，水下影子随鱼升高而缩小变淡。
- 跃起的鱼绘制在荷叶之上，不会被荷叶遮挡；其水下位置与编队轨迹不变，因此投喂、音乐编队、人物拖动和桌面鼠标路由均不受影响。
- 音乐停止后不再触发新的跃起，已开始的动作会自然完成。

可通过控制台关闭/开启：`Pond.setFishLeapEnabled(false)` / `Pond.setFishLeapEnabled(true)`。

实现位置：`web/pond.js` 中的 `addLeapSplash`、`startFishLeap`、`pickLeapFish`、`triggerMusicLeap`、`updateFishLeaps`，`drawKoi` 的位移/姿态分支，`drawScene` 的跃起鱼分层，以及 `noteMusicBeat` 的节拍触发。

## 男女双人音乐互动

两位人物都在场并播放音乐时，系统交替演出 14 套双人动作；第二位选择「美女形象」后，以美女造型参与，互动水花效果也更明亮。

- 原有 8 套：同步抱水、双人牵手游、前后追游、交替仰泳、波浪接力、对向伸手、交错换位、同步转体。
- 新增 6 套：击掌嬉水、绕圈追逐、并肩波浪、双人回旋、抛接水花、心形合舞。
- 新增动作包含成对手臂姿态、间距与朝向变化，以及击掌星芒、环形尾迹、波形水线、双人螺旋、抛物线水珠和心形水纹等特效。
- 动作与鱼类编队、音乐节拍、拖动荷叶、双击隐藏图标等功能互不干扰；任一人物隐藏时自动退回单人表演。

实现位置：

- `web/boss-dance.js`：`duetMoves`、`duetArmStroke`、`duetPoseAt`、`createDuet` 扩展为 14 套动作及对应间距、朝向参数。
- `web/boss-character.js`：`drawDuetInteraction` 根据当前动作在两人中点绘制水花特效，仅由第一位人物绘制，避免重复。双人搭档坐标是相对表演中心的偏移，绘制前统一经 `absolutePartnerPoint` 转为画布绝对坐标，修复了特效偶尔从屏幕左上角连出一条线的问题。
- `web/pond.js`：双人表演参数传递 `beauty` 标记，用于增强美女形象下的特效强度。
- `test/boss-dance.test.cjs` / `test/boss-duet-preview.html`：新增动作连续性测试与人工验收按钮。

### 互动设置

在音乐表演窗口新增「互动设置」分组，项目为「跟随系统」「循环预览」以及全部 14 个互动名称：

- **跟随系统**：不强制开启表演；有系统音乐且节奏跟随开启时才下水，互动按原逻辑自动轮换。
- **循环预览**：强制开启表演，14 套互动依次自动轮换，便于连续观察。
- **具体互动名称**：锁定该互动反复演出；锁定相位按 24 拍循环（同时是泳姿周期的整数倍），避免回到开头时姿态跳变。

选择会写入预览状态并跨窗口同步；实现分布在 `web/ui.js`（菜单与状态应用）、`web/pond.js`（`Pond.setDuetMove`）、`web/boss-dance.js`（`create().setMove` 与锁定相位）和 `main.js`（预览值白名单）。

## 版本号自动提升

本地定制版从 `1.3.1` 起采用「源码指纹驱动」的版本管理；2026-12-08 随官方 v1.4.0 升级对齐为 `1.4.0`：

- **触发方式**：只有本地定制源码（`desk-input.cs`、`main.js`、`preload.js`、`web/pond.js`、`web/boss-character.js`、`web/boss-dance.js`、`web/style.css`、`web/index.html`、`web/ui.js` 及 24 张美女形象 PNG）发生变化时，下次启动才把修订号自动 +1；单纯反复启动不会跳号。
- **同步范围**：`package.json` 与 `package-lock.json` 的版本号同步更新；v1.4.21 起托盘菜单不再显示版本号，版本由「关于」弹窗、更新中心与池塘设置展示。
- **作用**：官方更新器要求严格的 `x.y.z` 格式，并在官方版本更高时提示更新。当前本地版本 `1.4.21` 高于官方 `1.4.1`，可避免自动更新覆盖本地定制；后续本地源码变动会继续自动提升为 `1.4.22` 等。若官方再发布更高版本，可在更新中心点击「升级原版基础」（源码版三方合并 / 安装版定制升级包，见下方「官方升级对比与本机定制同步」），不要直接用原版安装包覆盖升级。
- **手动提升**：任意时刻可执行 `node tools/local-version.cjs --force` 强制 +1；`node tools/local-version.cjs` 仅按指纹判断；`node tools/local-version.cjs --sync-fingerprint` 只同步指纹不提版，用于把改动并入已发布版本。状态记录在 `local-version.json`，其中 `history` 保留最近 20 次提升记录。

实现位置：`tools/local-version.cjs`（指纹计算、版本递增、状态持久化），`start-tangli.cmd`（启动前调用，使用 Electron 内置 Node 运行时，无需额外安装 Node）。

## 池塘设置显示双版本号

「池塘设置」面板底部新增两行版本信息：

- **官方原版**：来自 `.local-sync/state.json` 的基线版本（当前 `v1.4.1`）。
- **本机定制版**：来自 `package.json` 的当前版本（当前 `v1.4.21`，由指纹机制自动提升）。

实现位置：`main.js` 的 `app:versions` IPC 处理器读取两个版本来源，`preload.js` 通过 `appVersions.get()` 暴露给渲染进程，`web/ui.js` 在打开设置面板时填充，`web/index.html` 与 `web/style.css` 提供两行显示与样式。

## 官方升级对比与本机定制同步

为避免官方发布新版本时直接覆盖本机定制，建立了一套「官方基线快照 + 三方合并」工作流。当前官方基线为 **v1.4.1**，本机版本 **1.4.21**；2026-12-19 已完成 v1.4.0 → v1.4.1 的同步升级（原版基础升级，0 核心冲突），暂无待同步升级。

### 目录结构

- `.local-sync/baseline-v1.4.0/`：官方 v1.4.0 的干净源码（275 个文件），作为对比基线。旧基线 `.local-sync/baseline-v1.3.0/` 保留用于历史对比。
- `.local-sync/state.json`：基线版本、本机版本、同步历史。
- `.local-sync/reports/diff-<时间>/`：本机定制对比记录，含 Markdown 报告与逐文件 unified diff。
- `.local-sync/previews/`：升级合并预览（默认 dry-run，不修改项目文件）。
- `.local-sync/backups/`：执行 `--apply` 前的自动备份。

### 常用命令

在 `D:\tangli` 目录下执行：

| 命令 | 作用 |
| --- | --- |
| `node tools/local-sync.cjs status` | 查看基线版本、本机版本与定制文件概览 |
| `node tools/local-sync.cjs diff` | 生成「本机 vs 官方基线」对比记录 |
| `node tools/local-sync.cjs check` | 查询 GitHub 官方最新版与发布说明 |
| `node tools/local-sync.cjs sync` | 下载官方新版，生成对比报告与合并预览（dry-run，不改文件） |
| `node tools/local-sync.cjs sync --version 1.4.x --apply` | 无冲突时应用合并结果，自动备份并切换基线 |
| `node tools/local-sync.cjs sync --version 1.4.x --apply --json` | 同上，并在 stdout 末尾输出 `TANGLI_SYNC_RESULT:<json>` 供更新中心解析 |
| `node tools/local-sync.cjs restore --backup <.local-sync/backups/...> --json` | 从升级前备份恢复项目文件与旧基线（升级后指纹校验失败时自动调用） |
| `node tools/local-sync.cjs rebase --archive <zip> --version <x.y.z>` | 人工解决冲突后，用指定官方源码更新基线 |

`sync` 也可用 `--archive <zip>` 指定本地官方源码包（须同时提供 `--version`），跳过网络下载。

### 标准升级流程

1. `node tools/local-sync.cjs check` 确认官方最新版。
2. `node tools/local-sync.cjs sync` 生成对比报告与合并预览。
3. 查看 `.local-sync/previews/sync-<时间>/upgrade-report.md`，依次包含：官方版本变更、本机定制清单、合并结果、冲突详情。
4. 无冲突时：`node tools/local-sync.cjs sync --version <版本> --apply`。工具会自动备份、写入合并结果、把基线切换到新官方版本，并由版本脚本把本机修订号 +1。
5. 有冲突时：工具**拒绝自动应用**。查看 `conflicts/` 中带冲突标记的文件，人工合并后把官方源码解压到新基线目录，用 `rebase` 命令登记基线。

### 已验证的行为

- 对比记录准确识别 9 个修改文件（含 7 个定制代码/页面、2 个版本文件）与 5 个新增文件。
- 同版本 dry-run：合并预览与本机 255 个文件逐字节一致（自动合并 9 个、保留本机新增 5 个、官方原样 241 个），定制零丢失；当时本机版本 `1.3.2`。
- v1.3.0 → v1.4.0 升级 dry-run：官方变更 42 个文件、0 冲突；合并结果 304 个文件（自动合并 14、保留本机新增 29、官方原样 261），本机定制零丢失。
- v1.3.0 → v1.4.0 正式 `--apply`：自动备份、合并落盘、基线切换与历史记录均正常；本地版本 1.3.10 对齐为 1.4.0，指纹复验稳定不重复跳号。
- 冲突场景：正确检测冲突、生成冲突标记文件，并拒绝 `--apply` 且不创建备份。
- 无冲突 `--apply`：自动备份、合并落盘、基线切换、历史记录全部正常。

实现位置：`tools/local-sync.cjs`（基线管理、差异报告、三方合并、安全应用），`.local-sync/`（基线、状态、报告、预览、备份）。

---

## 原版功能速览

以下为原作者版本的核心能力，本定制版完整保留：

- **看四季和天气**：春天有蝌蚪，夏天开荷花，秋天落枯叶，冬天会积雪。可选择城市并预览天气、时段与月相。
- **养鱼，或画一条鱼**：锦鲤、兰寿、孔雀鱼、斗鱼等七种鱼各有游姿；可调整默认鱼群大小与数量，给自绘鱼选品种、画花纹。
- **荷叶 Dock 与池畔小记**：把常用应用放在荷叶上，固定应用、切换窗口、后台找图标、桌面搜索文件；看三日天气、记今日事项、25 分钟专注计时。
- **鱼群音乐表演**：有节拍时鱼群游成爱心、荷花、双环等队形，人物随音乐起舞。

<details>
<summary>查看原版截图</summary>

![冬日正午的桌面鱼塘，六角雪晶飘过枯荷和游鱼](docs/screenshots/winter-snow.webp)

<p align="center"><img src="docs/screenshots/lotus-dock.webp" width="705" alt="荷叶样式的塘里 Dock，应用图标放在荷叶上，左右两端是锦鲤"></p>

| 池畔小记 | 鱼群音乐表演 |
| --- | --- |
| ![池畔小记展开后显示杭州天气、今日事项和专注计时](docs/screenshots/pond-journal.webp) | ![池塘里的鱼群随音乐排成爱心，两位好兄弟在中央表演](docs/screenshots/music-heart.webp) |

</details>

## 开始使用

1. 从上方「下载」安装本机定制版 v1.4.21（Windows x64 安装版或便携版）。
2. 在塘里窗口按 `F11` 铺到桌面。笔记本可试 `Fn + F11`，也可以右键水面选择「铺到桌面」。
3. 右上角进入「池塘设置」，查看定制功能、池畔小记外观、水底时钟与双版本号；右键系统托盘可启用 Dock、检查更新与设置开机启动。

直连 GitHub 较慢时，可使用镜像下载同一安装包：`https://gh-proxy.com/https://github.com/djl1359/tangli/releases/download/v1.4.21/Tangli-v1.4.21-Setup.exe` · `https://ghproxy.net/https://github.com/djl1359/tangli/releases/download/v1.4.21/Tangli-v1.4.21-Setup.exe`

## 安装包下载趋势

[![塘里 Windows 安装包累计下载趋势](docs/downloads/chart.svg)](https://github.com/devin2255/tangli/releases)

该图表统计原作者官方发行版的 Windows 安装包下载量；定制版下载计数不并入其中。

## 自动发布

仓库内的 `.github/workflows/local-release.yml` 会在 `package.json` 版本变化时自动构建 Windows 安装版、便携版、zip 补丁与两个安装版升级包，创建或更新对应 `v<版本>` 的 Release 并上传全部产物与校验文件。需要仓库 Actions 具备 `contents: write` 权限。本地手动发布顺序：`node tools/local-version.cjs` → 两个 `electron-builder` 构建 → `node tools/build-original-patch.cjs 1.4.0` → `node tools/build-upgrade-installers.cjs 1.4.0` → 生成校验文件并上传 Release。

## 开源协议

原作者 devin2255 的塘里原创源代码采用 [MIT License](LICENSE)，本定制版的原创修改同样沿用该协议。依赖、第三方数据、角色与美术素材适用各自的授权，产品标识与打赏码保留相关权利。本项目基于 [devin2255/tangli](https://github.com/devin2255/tangli) 升级修改，版权与署名归原作者及相应权利人。[城市数据来源](tools/build-china-cities.py) · [人物素材说明](docs/boss-assets.md) · [鱼群素材说明](docs/fish-assets.md)

## 支持塘里

如果你喜欢这口池塘，可以通过原作者提供的渠道自愿打赏，支持原作后续开发。定制版作者不提供独立打赏渠道。

<p align="center"><a href="docs/support/alipay.jpg"><img src="docs/support/alipay.jpg" width="360" alt="支付宝打赏二维码，点击查看原图"></a></p>

## 本地开发

在 Windows 上安装 Node.js 后运行以下命令。

```bash
npm ci
npm start
npm test
```

`npm run dist` 生成 Windows 便携版 `dist/塘里.exe`。
