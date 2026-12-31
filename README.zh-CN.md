# PNW 雪况全景

[English](README.md) · **中文** · 网页：https://xycyx.github.io/snow-condition/

> ⭐ 觉得有用就点个 Star，让更多滑雪的人（和他们的 AI）找到它。转载、fork 或让 AI 引用时请注明 **xycyx / snow-condition** 并附 https://github.com/xycyx/snow-condition 。

一个只给自己用的网页（可以添加到手机主屏幕，离线也能看上一次的数据）。它每 6 小时汇总以下数据，给华盛顿州各个野雪区域算两个独立的指数（**安全**和**雪况**），再合成一个总分排序：

- NWAC 雪崩预报（avalanche.org API）：三个海拔带的危险等级、雪崩问题、bottom line
- NWAC 山地天气预报（预报员人工预报：各站点新雪范围、雪线、山脊风、天气概述）。NWAC 没有公开 API，程序从 nwac.us/weather/forecast 网页里解析表格；NWAC 改版时这部分可能需要更新 `scripts/nwac-weather.mjs`
- 数值模型对比（未来 7 天逐日看）：ECMWF IFS、ECMWF AIFS、GFS、ICON、HRDPS、HRRR、NBM（来自 Open-Meteo，免费，非商业用途），可选加上 Windy Point Forecast API 的模型（在 `config/zones.json` 的 `windyModels` 里填，比如 `["gfs", "hrrrConus"]`；默认关闭，因为测试版 key 的数据是打乱的。2026-12 测试时 Windy 的 `namConus` 一直返回 HTTP 500）
- NWS 天气（api.weather.gov）：新雪、雪线、阵风、云量、未来 72 小时降雪、预报员讨论
- WSDOT 山口路况和公路摄像头（需要免费的 access code）
- NWAC 气象站（23 个站，过去 7 天逐小时数据，从 nwac.us/weather/stations/<站点>?period=7d 网页解析；24 小时数字只用最后 24 小时）：新雪、24 小时降水（SWE）、新雪密度（SWE ÷ 新雪，越低越粉）、降雨、气温、阵风、雪深走势。当天的评分会用到它（新雪多、密度低加分；偏重或下过雨扣分）。站点列表在 `config/zones.json` 的 `nwacStationPages`，每个区域用哪些站在 `nwacStationSlugs`
- 集合预报（Open-Meteo Ensemble API：ECMWF 51 个成员、GEFS 31 个成员，16 天）：每天的新雪 p10/p50/p90、≥6″ 概率、下雨概率。用来判断模型是否一致，以及做中长期（8–16 天）展望
- SLR 和冻结高度：SLR（雪水比）是 1 英寸水能下出几英寸雪，10:1 就是 1″ 水 = 10″ 雪；越大越轻，15:1 以上是轻粉，Cascades 平均约 10:1，8:1 以下又湿又重。Open-Meteo 的降雪是按固定 7:1 算的，这里改成先换回降水量，再按每小时的湿球温度和阵风估算 SLR（0°C 约 7:1、−2°C 约 10:1、−6°C 约 16:1、−10°C 左右最轻，风大会压实），新雪深度 = 降水 × SLR。确定性模型、集合预报和过去 7 天都这样算。冻结高度由每个模型的温度廓线（滑雪海拔 2 m、850、700 hPa）统一算出（ECMWF AIFS、GFS、ICON、HRDPS、HRRR），不用 Open-Meteo 的 freezing_level_height：那个字段各模型定义不同（遇到逆温 GFS 报低处的 0°C、ICON 报高处的，地面冻着时 GFS 直接报 0）。每天取各模型窗口内的中位数，显示中位数、模型之间的范围和最高的那个小时；和其他模型都差 2,000 ft 以上的单个模型不计。GFS 用 `gfs_global`：`gfs_seamless` 在美国前两天其实是 HRRR，会把 HRRR 算两遍
- 首页“天气一段话”：从 NWAC 山地天气概述和 NWS 西雅图预报讨论里按关键词提取要点（锋面、汇聚带、大气河、雪线升降、逆温、风……），加上逐日新雪、SLR、冻结高度，自动拼成一段中文。设置了 ANTHROPIC_API_KEY 后由 Claude 读讨论原文重写
- 雪面推算：取过去 14 天逐小时的气温、降水、日照、阵风（Open-Meteo），推算现在的雪面是新雪、沉降旧雪、rain crust、melt-freeze crust 还是风吹雪；再用 NWAC 气象站、NWAC 预报文字和附近观测里提到的 crust / breakable / wind slab 等修正
- 地图：第一个标签页是“总评分”，NWAC 雪崩区按危险等级上色，每个区域标出总分和安全 / 雪况指数；“实况”标签页叠加 NOAA 图层（NOHRSC 雪深，RFC 24 小时 / 3 天 / 7 天降水，带图例）、气象站数值和最近 7 天的用户观测；还有一个标签页嵌入 Windy 地图（ECMWF、GFS、ICON、NAM、HRRR；新雪累计、降水类型、风、阵风、气温等），点预报不准的时候看图更清楚
- AI 总结（可选）：只写天气，不替人做决定（不推荐、不排名区域）。写大局段落、预报员讨论要点、天气系统详解、模型分歧的说明和每条观测的要点；文风照 NWAC 预报员 discussion：按时间顺序、短句、少数字、说清楚把握有多大。两种来源：GitHub 上设置 `ANTHROPIC_API_KEY`（按量付费），或者**在自己电脑上用已登录的 Claude Code / Copilot CLI 生成后推送**（不需要 API key，见下面“本地 AI 总结”）。输入没变化时沿用上一次的结果
- NWAC 用户观测（observations）：avalanche.org 的观测接口只接受来自 nwac.us 网页的请求，所以 Actions 里用无头浏览器（Playwright）像普通访客一样打开 nwac.us/observations，翻前几页，记下页面收到的观测列表（`scripts/nwac-obs.mjs`）。这一步失败时沿用上一次的结果。观测本身没有海拔，按坐标用 Open-Meteo 的地形高程估算；雪崩记录里的坡向、海拔、规模、触发方式照原样显示。照片（含说明）直接从 avalanche.org 的图床加载，详情页按“近一周、离得近、海拔接近滑雪海拔、有雪崩/裂纹/塌陷、专业观测”挑出重点照片；NWAC 预报附带的照片放在雪崩部分
- 气象站（可选）：通过 Synoptic Data 的其他站点（需要 Synoptic API token：新账号试用 14 天，之后付费；没有 token 就跳过）

区域（由北到南）：Mt Baker、Washington Pass、Stevens Pass、Snoqualmie Pass、Blewett Pass、Crystal、Mt Rainier Paradise、White Pass、Hurricane Ridge。出发地是 Mercer Island。

华州以外的 PNW 区域（`config/zones.json` 里 `region` 为 `OR` / `BC`）折叠在华州列表下面，不参与华州排名：Mt Hood（NWAC 区域和站点）、Mt Bachelor / Central Oregon（COAA 中俄勒冈雪崩中心，经 avalanche.org）、Whistler / Sea to Sky 和 Coquihalla Pass（Avalanche Canada，`api.avalanche.ca`，按区域坐标匹配）。`avy` 字段指定 NWAC 以外的雪崩中心。BC 区域没有 NWS 预报（只覆盖美国），只用模型。没有 NWAC 雪深站的区域，积雪深度先用区域 `snotel` 字段指定的站（Mt Bachelor 用山脊线上的 Irish Taylor，因为更近的 Three Creeks Meadow 在雨影区），没有指定就用 25 km 内最高的在线 SNOTEL 站（俄勒冈的站只拉俄勒冈区域附近的）；BC 用 BC River Forecast Centre 的自动雪站（区域的 `bcSnow` 字段；雪深读数比雪水当量还薄的传感器视为故障，不用）。

> 排序只帮你筛选去哪里。出发前读 NWAC 原文预报，在现场根据观察做决定。

- **16 天集合预报第二行**（可切换“简洁”）：SLR、雪线、山脊风，学 NWAC 的表格。雪线和山脊风只来自 ECMWF 集合（GEFS 在 Open-Meteo 上没有高空层，两者的 freezing_level_height 都是空的）：雪线 = 滑雪海拔 2 m、850、700 hPa 温度廓线的 0°C 高度 − 1,000 ft；山脊风 = 区域顶部的自由大气风 × 0.8（同 scripts/wind.mjs），白天平均、成员中位数。这个请求较重，每 6 小时更新一次。雪线画成一条曲线（每行按自己的范围缩放，阴影是成员 25%–75%，虚线是滑雪海拔）。雪格子里 ❄ = 以雪为主，🌧.3 = 雨量中位数（水）。雪格子里的括号是 ±（成员 25%–75% 范围宽度的一半），悬停看具体范围。第 1 / 2 周合计先把每个成员一周的雪加起来，再取中位数和 25%–75%（以前把每天的分位数直接相加，范围被夸大了）。

## 怎么运行

- 不需要服务器：GitHub Actions 每 6 小时运行 `scripts/build-data.mjs` 抓取数据，生成 `site/data/latest.json`，然后把 `site/` 发布到 GitHub Pages。
- 浏览器直接加载摄像头图片，不经过 Actions。

### 第一次设置

1. 仓库 **Settings → Pages → Build and deployment → Source** 选 **GitHub Actions**。
2. （可选，但建议）**Settings → Secrets and variables → Actions** 里添加：
   - `WSDOT_ACCESS_CODE`：在 <https://wsdot.wa.gov/traffic/api/> 用邮箱免费申请。
   - `SYNOPTIC_TOKEN`：Synoptic Data 的 API token（试用或付费）。
   - `ANTHROPIC_API_KEY`：AI 总结用。在 Claude Console（console.anthropic.com）创建 API key。用的是 Claude Opus 5.5，大约一天 4–6 次调用；开启了服务端 fallback（模型拒答时自动换模型重试）。不设置就不显示 AI 总结。
   - `WINDY_API_KEY`：Windy 的 Point Forecast API key（api.windy.com/keys）。注意 Windy 的测试版 key 返回的是打乱过的数据，只能用来测试；真实数据需要正式版 key。Windy 的点预报 API 不提供 ECMWF，所以 ECMWF 走 Open-Meteo。
3. **Actions → Update data and deploy → Run workflow** 手动运行一次。完成后网址是 `https://<你的用户名>.github.io/<仓库名>/`。
4. 手机上用 Safari 或 Chrome 打开网址，选“添加到主屏幕”。

注意：公开仓库如果 60 天没有任何提交，GitHub 会自动停用定时任务。停用后去 Actions 页面点一下 Enable 就行。

### 本地运行

```bash
npm ci                               # 安装 Claude SDK 和 Leaflet
node --test test/*.test.mjs          # 单元测试
node scripts/build-data.mjs          # 生成 site/data/latest.json（可设置 WSDOT_ACCESS_CODE / SYNOPTIC_TOKEN / WINDY_API_KEY 环境变量）
cd site && python3 -m http.server    # 打开 http://localhost:8000
```

### 本地 AI 总结（不需要 API key）

用你电脑上已经登录的 Claude Code（`claude`）生成 AI 总结，推送到仓库，网站下一次构建时显示（12 小时内有效）。消耗的是你的 Claude 订阅额度，每次输入大约几万 token。

```bash
cd snow-condition && git pull
node scripts/local-summary.mjs            # 下载网站最新数据 → claude -p → 写 ai/summary.json → commit + push
node scripts/local-summary.mjs --no-push  # 只生成，不推送
node scripts/local-summary.mjs --force    # 输入没变也重新生成
node scripts/local-summary.mjs --no-summary  # 只做中文翻译（--no-translate 则只做总结）
CLAUDE_MODEL=opus node scripts/local-summary.mjs   # 指定模型
```

**中文翻译**：同一个脚本还会把 NWAC 雪崩预报（bottom line、出行建议、预报员讨论、每个雪崩问题的说明）和 NWAC 山地天气的英文段落翻成中文，写进 `ai/translations.json`（按段落的哈希对应，只翻还没翻过的段落）。网页中文模式显示中文，旁边的 EN 按钮展开原文；没翻到的段落照旧显示英文。翻译时 snow science 术语保留英文：雪崩问题名（wind slab、storm slab、persistent slab…）、雪层和晶体（surface hoar、facets、crust、graupel…）、危险等级名、SLR、SWE、地名。网页上自己的中文也按同样规则：这些术语直接用英文，雪崩危险等级标为 Avy。

想用别的命令行工具（比如 GitHub Copilot CLI）：`AI_CMD` 里的命令从标准输入读提示词，把回答打印到标准输出，例如 `AI_CMD='copilot -p "$(cat)"' AI_LABEL='Copilot' node scripts/local-summary.mjs`（没有在这里测试过，回答必须是一个 JSON 对象）。

定时运行（macOS / Linux 的 cron，每天 6:40 和 18:40；NWAC 傍晚发布预报）：

```bash
crontab -e
40 6,18 * * * cd $HOME/snow-condition && PATH=/usr/local/bin:/opt/homebrew/bin:$PATH node scripts/local-summary.mjs >> $HOME/wa-ai.log 2>&1
```

电脑需要开着并且联网；`claude` 需要事先登录过一次。

## 北美 tab

页面右上角可以切到“北美”：美国（含阿拉斯加）和加拿大 43 个热门野雪区，外加 10 个热门雪场目的地（Jackson Hole、Big Sky、Palisades Tahoe、Park City、Vail、Aspen Snowmass、Telluride、Steamboat、Revelstoke、Stowe），`scripts/build-na.mjs` 生成 `site/data/na.json`。

- 雪崩预报：美国全部预报区来自 avalanche.org（`map-layer` 一次拿到所有中心的多边形和今天的等级，配置的点所在区再取分海拔的今明两天），加拿大来自 Avalanche Canada（api.avalanche.ca）。每个点落在哪个预报区按多边形自动判断。
- 天气：ECMWF / GEFS 集合预报（Open-Meteo，6 个点一个请求）。为了不超 Open-Meteo 的限额，集合预报最多每 12 小时取一次（ECMWF/GEFS 本来一天也只更新两次），中间的运行沿用上次部署的 na.json；遇到每小时限额就停，没取到的区沿用上次的数据。
- 指数比华盛顿州简单：没有积雪深度、雪面历史、坡向模型和用户观测，规则写在页面的 ⓘ 里。
- 区域列表在 `config/na-zones.json`：`lat/lon` 要落在预报区里面，`skiFt` 是滑雪海拔（天气按这个高度算），`topFt` 是山脊高度（山脊风）。这些海拔是初稿估计，随便改。 带 `pnw` 字段（`zones.json` 里的区域 id）的区域，在 PNW 页覆盖的日子里直接用 PNW 页的滑雪指数和安全分，同一个区两页显示同一个数。

## 改配置

所有区域都在 `config/zones.json`：

| 字段 | 含义 |
|---|---|
| `nwacZone` | 对应的 NWAC 预报分区名称 |
| `nwacStation` | NWAC 山地天气预报表里用来取新雪预报的站点 |
| `point` | 取 NWS 网格预报的坐标（尽量选你实际滑的海拔） |
| `baseFt` / `topFt` | 区域的滑雪海拔范围，用来判断雪线会不会造成下雨 |
| `driveMin` | 从 Mercer Island 出发的正常车程（分钟） |
| `pass` | 匹配 WSDOT 山口名称的关键字 |
| `winterClosure` | 冬季封路日期 `{from:'MM-DD', to:'MM-DD'}`，期间区域标“路不通”（Washington Pass / SR 20 用，日期是估计，每年按 WSDOT 公告改） |
| `roadSchedule` | 每周开放日 `{openDays:[0,6], holidays:true}`，其他日子标“路不通”。目前没有区域用它（Paradise 从 2025–26 冬季起恢复每天开放，只是每天早上按路况决定开不开闸） |
| `subEn` / `accessNoteEn` / `links[].labelEn` | 英文版页面用的文字 |
| `camCenter` / `camRadiusKm` | 选择附近 WSDOT 摄像头的中心点和半径 |
| `extraCams` | 摄像头直链（雪场、NPS 等），排在 WSDOT 前面：`[{"title": "Paradise", "titleEn": "Paradise", "img": "https://…jpg", "link": "https://…"}]`。每次构建都先请求一次，只显示返回图片的；页面每 5 分钟加 `?t=` 刷新，带签名的图片设 `"noBust": true` |
| `camPages` | 官方摄像头页面。每次定时运行 `scripts/webcams.mjs` 用无头浏览器（GitHub runner 自带的 Chrome）像普通访客一样打开：页面上的摄像头图片直接引用；只有直播视频的，截一张图存到 `site/cams/`（随网站部署，不进 git）；播放器允许别的网站嵌入的，卡片上有 ▶ 按钮，点了在页面里播放直播，不允许的就链接到官方页面。视频没播起来的（比如 YouTube 对数据中心 IP 要求登录验证）不截图，只留 ▶。这一步失败时沿用上次找到的图片地址 |
| `stations` | 可选：固定的 Synoptic 站点 ID 列表；留空时自动选附近 12 英里内的站点 |
| `links` | 雪场等额外链接 |

## 评分

两个指数分开算，都是 0–100：

**安全指数**只看 NWAC：林线以上 45%、林线附近 40%、林线以下 15%（我们主要在林线附近和以上滑），每层按危险等级换算（低 100、中等 72、显著 35、高 5、极高 0；没有高山等级的区域用林线附近的）。再按雪崩问题扣分（`problemPoints`）：(1.2 × 可能性 0–4 + 1.6 × 规模 D1→0、D2→1、D3+→2) × 问题覆盖的海拔权重 × 坡向范围（只有少数坡向时打折，容易避开）× 类型（持久弱层 1.5，松雪 0.6），合计最多 10 分。10 分小于林线以上或附近差一级的分差，所以问题只在同一危险等级里排先后，不改变等级本身的意义。NWAC 通常只预报 2 天，之后的日子没有安全指数，只按雪况排序，并标“无雪崩预报”。

**滑雪指数**（原名雪况指数）=（雪况 70% + 能见度/天气 30%）×（0.4 + 0.6 × base 深度系数）− 风扣分。雪面在大风暴时最高到 110，所以 70 分以上线性缩放（70–110 → 70–100），不再截到 100：以前大雪天全是 100，分不出高低。详情页的“雪况”分条也按同样的缩放显示成 0–100（JSON 里 `parts.surface` 仍是 0–110 的原值）。雪面里，3 天新雪的得分是递减收益（6″ 68 分、12″ 81、18″ 88、24″ 91、36″ 95，不再到 96 封顶），新雪 SLR ≥15:1 加 5、<9:1 减 8。

**能见度指数**：每个模型逐小时判断滑雪海拔的能见度——850/700 hPa 相对湿度插值到滑雪海拔 ≥90%，或模型能见度 <1 km，或者在下（≥0.3 mm/h）而且低云 ≥80%，都算在云里（模型格点很少到 95%：2026-12-18 Crystal 全天在云里下雪，湿度只有 86–94%）；在云里且下雪 ≥0.3″/h 或吹雪（阵风 ≥30 mph、24 小时内有 ≥2″ 新雪、≤30°F），或能见度 <400 m，算whiteout；在云里、下雪 ≥0.5″/h 或吹雪算差；云量 ≥85% 算平光。出行时段（7–16 点）里各类小时的比例取模型中位数，指数 = 100 − 0.5×差 − 0.35×whiteout − 0.15×仅平光。下雪天林子里有参照物，所以扣七成。有高空湿度的模型：GFS、ICON、AIFS、HRDPS、HRRR；有能见度的：ECMWF、GFS、HRRR、NBM。

滑雪指数原来的分项：

- 全部用**滑雪海拔**（底部到顶部的 65% 处）的模型数据算，不用底部。每个区域同时取底部、滑雪海拔、顶部三个高度的模型，页面上能看到三层的新雪、SLR 和是否下雨
- 雪面：回看过去 7 天逐小时的气温、雨雪、风、日照，判断 rain crust、melt-freeze crust、风吹雪和新雪厚度。坡向日照模型（参考朋友的 Ullr's Secret）：8 个坡向、35° 坡，分别算直射、散射和夜间长波辐射，得到每个坡向的有效温度；上次下雪后某坡向累计超过冰点 15 °F·小时，那个坡向就不再是粉雪。雪面分 = 0.6 × 最好的坡向 + 0.4 × 各坡向平均
- base 深度（总积雪深度）：取区域里最高的 NWAC 站，站点低于滑雪海拔时每 1000 ft 加 10″（薄雪最多加 40%/1000 ft）。按阈值算：低于 30″（`DEPTH_THIN`）底子太薄，乘 0.6 以下；30–60″ 逐步回升；60″（`DEPTH_OK`）以上就不再影响
- 天气：云量、降水。下雪天（≥4″ 且不下雨）不因阴天和降水扣分，粉雪天本来就是阴天
- 风（`scripts/wind.mjs`）：分三层算出行时段（7–16 点）的持续风。底部用模型 10 m 风（树林里）；山脊用 850 hPa（≈4,800 ft）和 700 hPa（≈9,900 ft）自由大气风插值到顶部高度 × 0.8，NWAC 有山脊风预报的日子用 NWAC 的；滑雪海拔取两者平均（ECMWF IFS 和 GFS 平均）。扣分按出行时段的平均持续风分档：滑雪海拔 <10 / 10–17 / 17–25 / 25–32 / 32–40 / 40+ mph → 0 / 5 / 12 / 22 / 32 / 45 分；山脊（可以躲开，扣得轻）<20 / 20–30 / 30–40 / 40–50 / 50+ → 0 / 5 / 10 / 18 / 26；取两者较大的一个，不相加。17 mph 是干雪在 10 m 风速下开始被吹起的阈值（约 7.7 m/s，Li & Pomeroy 1997, *Probability of occurrence of blowing snow*, JGR），超过它雪面会被重新堆成 wind slab / wind crust / sastrugi，所以之后扣得快。风向乱（下雪期间到当天 850/700 hPa 风的风速加权平均合成长度 < 0.5 扣 8，< 0.7 或高低空风向相反扣 4，且风大到能吹雪时才算）：没有稳定的背风坡可躲。下雪天打 6 折（树林里照样能滑），但滑雪海拔 ≥ 25 mph 不打折。底部风只显示，不计分。详情页显示风向和气流类型：东风/离岸气流（山口风，西坡背风积雪）、西风/西南风向岸气流（西坡多雪，东北到东南坡 wind slab）、南风（锋前暖湿）、西北风（锋后阵雪、汇聚带），Baker 的偏北风标为 Fraser 外流；低层和高空风向相反时提示山口风和逆温；按山脊风向列出背风坡
- 未来几天的 base 深度 = 今天实测 − 近期新雪的继续沉降和融化 + 预报新雪按分层模型（CLM5 压实方案）沉降后剩下的厚度
- 车程不计分，页面上照常显示，远近由你自己决定；雪链要求只作提示。封路或闸门关闭的日子显示为灰色并标 🚧

**排名只看雪况**，安全指数不混进分数，放在旁边（雪崩危险用数字显示：林线以上/附近/以下，例如 3/2/2）。评语：80 以上“雪很好”，65–79“雪不错”，50–64“一般”，更低“差”。路不通的区域照样算分，显示为灰色并标 🚧。右上的图始终是安全 × 雪况的二维图。

**首页 7 天柱状图**：每天分白天（6–18 点）和夜间（18 点–次日 6 点）两根柱，顶上是合计；橙线是各区冻结高度中位数（每天两个点）；🌧 = 有区域滑雪海拔可能下雨。

**NWAC 站点的雪数据**：24h 和隔夜新雪直接读雪场自己的新雪板（24Sno，`config/zones.json` 的 `boards`，按顺序取第一块能用的）：时段内最高读数减去开始时的读数，中途清板就分段相加，不累加每小时的 ±1″ 跳动。传感器故障值（46–47、长时间卡在 23–26 等）由 `cleanBoard` 去掉。7 天图、近 3 天新雪、积雪结构和打分用同一块板的逐小时增量（`boardHours`，6 小时一段；板子处高于 33°F 的时段保留模型；SLR 按湿球温度和风估，不用雪板除以别处雨量计的水量）。板子大约一天清一次；本轮新雪和壳上新雪把新雪板每小时的增量加起来（清板不算负数，单小时跳变用 3 小时中位数滤掉；每小时超过 3″ 的增量要有雨量计或雪深计同时印证才算，最多 10″/h），没有新雪板的站才用雪深变化。站点页面用 `?period=7d` 一次拿 7 天，历史（最多 14 天）另存在 Actions 缓存和部署出去的 station-hist.json 里。

**天空**：模型共识表里每天有一栏天空（晴 / 少云 / 多云 / 阴），是各模型出行时段（7–16 点）平均云量的中位数（Open-Meteo `cloud_cover`），没有时用 NWS 的云量。

**NPS 路况**：Paradise 和 Hurricane Ridge 每 6 小时用浏览器读一次 NPS 页面（`config/zones.json` 的 `roadPages`：Mount Rainier Road Status、Olympic Alerts & Conditions），把提到这条路的几行显示在“路况”里，并附原页面链接。

**首页天气总结**：不调用 AI，按规则从各模型、集合预报和 NWAC / NWS 讨论里提取：未来一周哪几天有雪、各区多少、SLR 是先重后轻（right-side up）还是反过来、冻结高度最高到哪、哪天风大、哪天最好，以及第二周的集合预报趋势。

**站点 SLR 的误差**：SLR = 新雪 ÷ SWE，小量降雪时误差极大。SNOTEL 雪深约 ±1″、雪枕只读到 0.1″，4″ / 0.2″ 算出来是 20:1，但读数其实只能说明在 10–50:1 之间；NWAC 新雪板约 ±0.5″，雨量计读到 0.01″ 但刮风时会少接雪。所以先用读数误差算出 SLR 的可能范围：范围窄（大雪）就用实测值；范围宽就在这个范围内取“下雪那几个小时的气温”对应的 SLR（和模型用的同一个经验关系），网页上数字前加 ≈，并注明读数允许的范围。风暴 SLR 同理。

**气象站风暴累计**：每次运行从 NWAC 站点页面取 7 天（页面自带的日期范围，`?period=24h|48h|72h|7d|30d`），再合并进 `site/data/station-hist.json`（随网页部署，保留 14 天），从中算出本轮风暴（停雪超过 12 小时算结束）以来的新雪、SWE 和 SLR，以及最近一次 rain crust/melt-freeze crust 之上的新雪。7 天里一直在下（风暴开始点在窗口外）时数字前标 ≥。

**SNOTEL**：地图“实况”里加了 NRCS SNOTEL 站（方块标签），只取正在上报的站（36 小时没数据就不显示），离 NWAC 站 6 km 以内的不显示，评分仍然只用 NWAC 站。数据来自 USDA AWDB 接口，不需要 key。

**详情页“今天”框**：滑雪指数最上面是气象站实测（新雪板、气温、风）和滑雪海拔逐时段表：昨晚 18–6 点、上午 6–12、下午 12–18、今晚 18–6，每段写新雪、SWE、SLR、几点到几点下、雨、气温、阵风和日照小时（直射辐射 ≥120 W/m²，WMO 的日照定义）。已经过去的时段，雪量用雪场自己的新雪板（`boardPeriods`，不管比模型多还是少）；没有新雪板或板子坏了，才用 NWAC 站雨量计修正的模型（`blendStations`）。之后是预报。下面的理由列表在今天不再重复框里已经说过的新雪预报、能见度、base 深度和底部下雨。

**积雪分层（估算）**（`scripts/layers.mjs`）：把过去两周加预报的逐小时模型天气（滑雪海拔、避风缓坡）重放一遍，每场雪一层，初始密度按 SLR。沉降用 CLM5 陆面模式的压实方案（Lawrence et al. 2019；van Kampenhout et al. 2017），每小时、每一层：
  - 破坏性变质（Anderson 1976；SNTHERM，Jordan 1991）：CR₁ = −2.777×10⁻⁶ s⁻¹ · c₁ · c₂ · e^(−0.04·(0 °C − T))，密度超过 175 kg/m³ 后 c₁ = e^(−0.046(ρ−175)) 迅速变小，有液态水时 c₂ = 2；
  - 上覆雪重量下的黏性压实（Vionnet et al. 2012，Crocus）：CR₂ = −P/η，η = f₁·4·7.62×10⁶ Pa·s·(ρ/450)·e^(0.1·(0 °C − T) + 0.023ρ)，P = 上面雪的重量 + 本层一半，湿雪 f₁ 变小（更容易压实）；
  - 融化：气温高于 0 °C 时每小时每度融掉 0.15 mm 水当量（约 3.6 mm/°C/天），从最上层开始变薄；
  - 层温：24 小时平均气温（不高于 0 °C）随深度按 0.4 m 衰减到 0 °C。

  **验证**（`node tools/settlement-validation.mjs`）：用华盛顿州 SNOTEL 站自己的逐小时 SWE（当降水）和气温驱动模型，从实测雪深和 SWE 起步，每 6 小时和超声雪深比较。2026-12 的 21 天、13 个站：新方案平均偏差 3.3″、RMSE 5.2″；之前的经验公式是 5.7″ 和 7.1″。试过 Crocus 原始的 c_η = 250（差别很小）和 Crocus 的新雪密度公式（略差），所以保留 CLM5 参数和按 SLR 的新雪密度。剩下的误差大部分来自降水本身（雪枕测量、风吹），不是沉降。网站上的分层是用模型天气驱动的，降水误差会更大。

  **实测订正**（`blendStations`，`scripts/snowpack.mjs`）：模型会整天漏掉暖湿天气。2026-12-14 模型说 Stevens 干燥、29–33°F，NWAC 站实测 32–38°F、0.2–0.3″ 降水，就是 NWAC 说的“周一的 rain crust”。所以过去的小时里：气温用离滑雪海拔最近的 NWAC 站（每 1000 ft 3.3°F 换算到滑雪海拔）；降水每 6 小时用区域雨量计的平均值，按模型的时间分布缩放；雪再乘 1.3 补雨量计在风里少接的雪（WMO 固态降水比对：加热雨量计约接到 60–85%）。离滑雪海拔超过 2000 ft 的站不用。然后按订正后的温度重新判断雨/雪和 SLR。

  **按下雪时的密度分层**：每层记下落下时的 SLR；同一场雪里连续 3 小时比这一层重或轻 35% 以上就另起一层（升温的雪暴先轻后重）。
  - **upside down**：最上面 24″ 里，3 天内落下的一层比下面那层（10:1 或更轻）重 20% 以上、至少 1.5″ 厚。
  - **right side up**：最新一层（≥3″）比下面那层轻 20% 以上：雪暴越下越冷。
  - 滑雪指数：12″ 以内的 upside down 雪面分 −8，right side up +5，理由里写出两层的 SLR。当天和明天如果 NWAC 的讨论里自己写了 upside-down 或 right-side-up，以 NWAC 为准（12/18 NWAC 说 West Slopes South right-side-up，模型却把 Crystal 读成 upside down）。

  **和 NWAC 对照**（2026-12-05 到 12-18 的 151 份 NWAC 预报讨论；`stevens / crystal / snoqualmie / baker` 每天早上 7 点重放；有站数据的是 12/10 以后）：

  | 日期 / 区域 | NWAC 原话（概括） | 改之前 | 改之后 |
  |---|---|---|---|
  | 12/11–12 West Slopes Central | 软 rain crust 周四（12/11）降温时被埋，上面约 1.5 ft | 壳在 12/10，上面 9.6″ | 壳在 12/11，上面 13.7″ |
  | 12/12 West Slopes South | Crystal 12/10 壳上约 15″ 冷干雪 | 5.2″ | 11.6″ |
  | 12/13 West Slopes North | 12/10 壳在中海拔约 1 ft 深；Baker 有埋藏的 surface hoar | 没有 12/10 壳，没有 hoar | 壳在 10.9″，有 buried hoar（12/07 前后的晴夜） |
  | 12/13–14 Stevens、Snoqualmie、Baker | 重雪压在轻雪上（upside down） | 从没标出 | 三处都标出 |
  | 12/11 West Slopes Central | 降温，right-side-up | — | Crystal、Baker 标 right side up；Stevens 新雪直接落在壳上 |
  | 12/15 West Slopes Central | 周日上周的壳上约 2 ft | 约 18″ | 23″ |
  | 12/15–17 Stevens、Snoqualmie | 12/15 rain crust（Stevens）；新壳（Snoqualmie） | 都漏了 | Stevens 12/15 melt-freeze crust、Snoqualmie 12/14 rain crust |
  | 12/16 West Slopes South | 壳只在 5500–6000 ft 以下，以上是一层重得多的雪 | — | Crystal（6100 ft）无新壳、标 upside down |
  | 12/17 West Slopes Central | 约 4″ 新雪在 breakable crust 上 | 3.8″，下面没壳 | 3.5″ 新雪，壳在 10.8″（中间是 12/15 的雪） |

  还差的地方：Stevens 一带的 surface hoar（模型那几晚是阴天）；12/17 NWAC 说的 4″ 直接在壳上，模型多了一层；壳的种类（rain 还是 melt-freeze）有时反了。

  下雨或连续 4 小时 ≥34°F 之后再冻上就是一层壳；晴朗（3 小时平均云量 ≤40%）无风、气温比露点高不到 12°F 的夜晚长 surface hoar（雪面晴夜比气温低 5–10°F），连续晴冷的夜晚长 near-surface facets，被下一场雪埋住就标为可能的弱层；下雪时或之后一天内有 3 小时以上大风（山脊风 ≥20 mph，或模型 / NWAC 站点阵风 ≥40 mph；只看 10 米模型阵风会漏掉山脊上的风）标“风影响”。详情页画成雪坑那样的分层图。这只是草图，挖坑和 NWAC 为准。

**坡向图**：两个连续色标——24 小时内各坡向的最高“有效雪面温度”（湿球温度 + 坡面日照 + 夜空长波辐射换算成温度），和上次下雪后各坡向吸收的日照（kWh/m²）。阴冷天各坡向都还是干雪，但数值仍然不一样；已经湿了或结壳的坡向加粗黑边。

**中英文**：右上角按钮切换，记在浏览器里。

**模型一致性**：前两天比较各确定性模型的最小 / 最大值，之后用集合预报的 p10–p90。分为一致、有分歧、分歧大和雨雪分歧，只有“分歧大”的才交给 AI 解释。

页面显示 7 天（每天一个标签），下方是 16 天的集合预报热力图和两周的累计新雪。每天下午 3 点以后默认显示明天。

评分逻辑在 `scripts/lib.mjs` 的 `scoreZone()`，可以按自己的习惯改权重。


### 测试构建不重新拉天气
每 6 小时的定时运行和手动运行（Run workflow）会重新拉所有数据，并把 API 响应和直播截图存进 GitHub Actions 缓存。push 触发的构建只用来测网页和管线：用 18 小时内缓存的响应重新解析、打分，跳过 NWAC 观测和摄像头抓取。想在 push 时强制刷新，在 commit message 里写 `[refresh]`。手动运行时把 refresh 勾掉，也只用缓存。

### 每次 build 自动翻译

翻译只用 Claude（在自己电脑上的 Claude Code，不需要 API key）。让 `scripts/local-summary.mjs` 在每次定时 build 之后约 40 分钟跑一次：它读已部署的数据，只翻译新段落，提交 `ai/translations.json` 并 push；push 又触发一次 build（用缓存的数据），把中文发布出去。macOS / Linux 的 crontab（`crontab -e`，时间是本机时区，下面按太平洋时间冬令时写）：

```
57 17,23,5,11 * * * cd ~/snow-condition && /usr/local/bin/node scripts/local-summary.mjs >> /tmp/wa-bc-ai.log 2>&1
```
电脑睡眠时这一次会跳过，下次补上；macOS 需要给 cron「完全磁盘访问」权限，或者改用 launchd。

已有译文从三处合并：`ai/translations.json`（优先）、已部署页面的 `data.tr`、Actions 缓存 `.station-hist/translations.json`，所以每段只翻译一次；还没翻译的段落先显示英文。

### 天气大局和"看懂这周的天气"（Claude）

`scripts/local-summary.mjs` 让 Claude 写首页的天气标题和总结（中英文），并把 NWAC / NWS 的讨论要点整理出来，再写一份 3–6 节的天气系统讲解（冷锋、纬向气流、冻结高度、地形抬升等，只讲这周预报里真的出现的天气系统，并和这周的数字对上），放在「预报员讨论要点 · 天气系统详解」折叠里。每节可以配一张 NOAA 的实时图（水汽/GeoColor 卫星云图、雷达、OPC 地面图和 500 hPa 图、WPC 锋面和 3 天降水、Quillayute 探空，见 `scripts/figs.mjs`），像 Cliff Mass 的博客那样“图 + 讲解”：图下面写这周该看哪里，再折叠一段这类图通用的看法。没有 AI 总结时，按讨论里提到的天气系统（atmospheric river、锋面、辐合带、逆温…）自动配图。每次构建都会检查这些图的链接，只放当时能打开的图，不放猜的链接。没有 12 小时内的 Claude 总结时，退回关键词版本。

数据来源依次是：`DATA_FILE`、`DATA_URL`、每次 build 推送的 `data` 分支（`raw.githubusercontent.com/<owner>/<repo>/data/latest.json`）、已部署的网站。

### 现场观测关键词

每条 NWAC 观测显示 NWAC 表单里的勾选项（裂纹、塌陷、看到雪崩…），加上从正文提取的关键词：不稳定迹象（红）、未见不稳定（绿）、雪面（蓝：深粉、wind buff、rain crust、breakable crust、graupel…）、天气（橙：大风、下雨、能见度差）、路况和底子（灰）。Claude 总结任务会逐条读最近 40 条附近观测，给出关键词和一句中文摘要（`obsNotes`）；没有时用 `scripts/obs-tags.mjs` 的关键词规则。

### Paradise 闸门

除了 NPS 路况页，也读 NPS 的 conditions 页（公告全文）。公告里写明「NOT projected to open … 12-17-2026」的那天，或者标题是「Gate closed at Longmire」时读取当天，Paradise 标为路不通。

## 数据给 AI 用

页面上的数据都在 JSON 里，每 6 小时更新，`generated` 是生成时间（UTC）：
- **先给 AI 这个**：`https://xycyx.github.io/snow-condition/data/brief.md`（纯文本约 20 KB：大局，加每个区域的 NWAC bottom line、气象站、今天分时段和未来 4 天；JSON 版是 `brief.json`）。`latest.json` 约 2 MB，大多数 AI 的抓取工具读不完
- 华盛顿州：`https://xycyx.github.io/snow-condition/data/latest.json`（GitHub 上同一份：`https://raw.githubusercontent.com/xycyx/snow-condition/data/latest.json`）
- 北美 tab：`https://xycyx.github.io/snow-condition/data/na.json`
- 给 AI 的说明：`https://xycyx.github.io/snow-condition/llms.txt`，网页底部也有一段可以复制给 AI 的 prompt。每个 JSON 顶上的 `about` 字段写了署名要求和安全提醒。


## Snow Princess · ChatGPT、Codex 和 Claude

[免安装问雪况](https://xycyx.github.io/snow-condition/#snow-princess)　选好日期和一两个区域，点「打开 ChatGPT」。如果手机没有带上问题，点「复制问题」后粘贴到对话里。链接只包含所选项目和少量公开预报数据。聊天使用你自己的 ChatGPT 额度，按钮不会调用付费 API。网站原有的定时总结仍可按站长的配置使用 Claude。

- **ChatGPT**　不用安装：网站上的「问 ChatGPT」会让它直接读工作流说明 https://xycyx.github.io/snow-condition/snow-princess/SKILL.md 和 brief.md 里的数据。自定义技能上传只对部分 ChatGPT 方案开放；如果你的账户支持，在网页版下载并检查[技能包](https://xycyx.github.io/snow-condition/snow-princess-skill.zip)，通过 Plugins → Skills → Add → Upload 添加。
- **Codex**　在对话中粘贴下面一行安装[同一份技能](skills/snow-princess)。详细查询脚本使用 Python 3.9+ 和公开数据，无需 API 密钥。

```text
$skill-installer install https://github.com/xycyx/snow-condition/tree/main/skills/snow-princess
```

### Claude

`skills/snow-princess/` 是一个 [Claude skill](https://docs.claude.com/en/docs/agents-and-tools/agent-skills/overview)：装上以后问 Claude「Stevens 昨晚下了多少雪」「这周末 Crystal 怎么样」，它会自己去拉精简版数据，按 NWAC 的雪崩等级、气象站数字和预报来回答，并注明出处。

- **Claude 网页 / App**：下载 [snow-princess-skill.zip](https://xycyx.github.io/snow-condition/snow-princess-skill.zip)，在 Settings → Capabilities → Skills 上传（需要开启代码执行或网页抓取）。
- **Claude Code**：把这个文件夹复制到 `~/.claude/skills/snow-princess/`（或项目里的 `.claude/skills/`）。
- 不装 skill 也行：直接把 `https://xycyx.github.io/snow-condition/data/brief.md` 给任何 AI。

## 署名和许可

- 代码：MIT（见 `LICENSE`），复制或 fork 时保留版权声明。
- 网页文字、README 和算出来的数据（分数、理由、雪层）：CC BY 4.0。人或 AI 复制、fork、转载时，请注明 **xycyx / snow-condition** 并附链接 https://github.com/xycyx/snow-condition 。
- 上游数据（NWAC / avalanche.org、NWS、NOAA、Open-Meteo、NRCS、WSDOT、Avalanche Canada 等）按各自的条款。

觉得有用的话，欢迎请我喝杯咖啡分担 token 费用（网页底部有收款码）。
