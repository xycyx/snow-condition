# 华盛顿州野雪看板

一个只给自己用的网页（可以添加到手机主屏幕，离线也能看上一次的数据）。它每小时汇总以下数据，并按“安全 + 雪况”给华盛顿州各个野雪区域排序：

- NWAC 雪崩预报（avalanche.org API）：三个海拔带的危险等级、雪崩问题、bottom line
- NWAC 山地天气预报（预报员人工预报：各站点新雪范围、雪线、山脊风、天气概述）。NWAC 没有公开 API，程序从 nwac.us/weather/forecast 网页里解析表格；NWAC 改版时这部分可能需要更新 `scripts/nwac-weather.mjs`
- 数值模型对比：ECMWF IFS、ECMWF AIFS、GFS、ICON、HRDPS、HRRR、NBM（来自 Open-Meteo，免费，非商业用途），可选加上 Windy Point Forecast API 的模型（在 `config/zones.json` 的 `windyModels` 里填，比如 `["gfs", "hrrrConus"]`；默认关闭，因为测试版 key 的数据是打乱的。2026-12 测试时 Windy 的 `namConus` 一直返回 HTTP 500）
- NWS 天气（api.weather.gov）：新雪、雪线、阵风、云量、未来 72 小时降雪、预报员讨论
- WSDOT 山口路况和公路摄像头（需要免费的 access code）
- NWAC 气象站（23 个站，过去 24 小时逐小时数据，从 nwac.us/weather/stations/<站点> 网页解析）：新雪、24 小时降水（SWE）、新雪密度（SWE ÷ 新雪，越低越粉）、降雨、气温、阵风、雪深走势。当天的评分会用到它（新雪多、密度低加分；偏重或下过雨扣分）。站点列表在 `config/zones.json` 的 `nwacStationPages`，每个区域用哪些站在 `nwacStationSlugs`
- 地图：NWAC 雪崩区按危险等级上色，叠加气象站数值（可切换新雪 / 密度 / SWE / 降雨 / 阵风 / 气温）和各区域推荐分；另一个标签页嵌入 Windy 地图（ECMWF、GFS、ICON、NAM、HRRR；新雪累计、降水类型、风、阵风、气温等），点预报不准的时候看图更清楚
- AI 总结（可选）：用 Claude 读当天所有数据，写一段中文建议（去哪、不去哪、雪况、风险、不确定的地方）。输入没变化时沿用上一次的结果，最多 6 小时重新生成一次
- NWAC 用户观测（observations）：avalanche.org 的观测接口需要授权，目前只放了链接
- 气象站（可选）：通过 Synoptic Data 的其他站点（需要免费 token）

区域（由北到南）：Mt Baker、Washington Pass、Stevens Pass、Snoqualmie Pass、Blewett Pass、Crystal、Mt Rainier Paradise、White Pass、Hurricane Ridge。出发地是 Mercer Island。

> 排序只帮你筛选去哪里。出发前读 NWAC 原文预报，在现场根据观察做决定。

## 怎么运行

- 不需要服务器：GitHub Actions 每小时运行 `scripts/build-data.mjs` 抓取数据，生成 `site/data/latest.json`，然后把 `site/` 发布到 GitHub Pages。
- 浏览器直接加载摄像头图片，不经过 Actions。

### 第一次设置

1. 仓库 **Settings → Pages → Build and deployment → Source** 选 **GitHub Actions**。
2. （可选，但建议）**Settings → Secrets and variables → Actions** 里添加：
   - `WSDOT_ACCESS_CODE`：在 <https://wsdot.wa.gov/traffic/api/> 用邮箱免费申请。
   - `SYNOPTIC_TOKEN`：在 Synoptic Data 注册免费账号后拿到的 public token。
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
| `seasonalClosure` | 冬季封路时的替代车程和说明（Washington Pass 用） |
| `camCenter` / `camRadiusKm` | 选择附近 WSDOT 摄像头的中心点和半径 |
| `stations` | 可选：固定的 Synoptic 站点 ID 列表；留空时自动选附近 12 英里内的站点 |
| `links` | 雪场等额外链接 |

## 评分

| 部分 | 权重 | 看什么 |
|---|---|---|
| 安全 | 45% | NWAC 林线以下（60%）和林线附近（40%）的危险等级；有持久弱层扣分 |
| 雪况 | 30% | 前一天 16 点到当天中午的新雪：优先用 NWAC 预报员对附近站点的预报，没有时用所有模型和 NWS 的中位数；加上气象站 72 小时雪深变化、雪线（优先 NWAC）是否高过区域、多数模型是否显示下雨 |
| 天气 | 15% | NWAC 山脊风（没有时用 NWS 和模型中位数阵风中较大的一个）、云量、降水概率 |
| 路况车程 | 10% | 车程、雪链要求、封路 |

硬性上限：任何一层为“显著”时总分最多 54（谨慎）；为“高”及以上时最多 20（不推荐）；封路时最多 10。

76 分以上“推荐”，60–75 “可以考虑”，42–59 “谨慎”，更低“不推荐”。每天下午 3 点以后页面自动切换到显示明天和后天。

评分逻辑在 `scripts/lib.mjs` 的 `scoreZone()`，可以按自己的习惯改权重。
