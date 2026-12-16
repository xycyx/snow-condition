# 华盛顿州野雪看板

一个只给自己用的网页（可以添加到手机主屏幕，离线也能看上一次的数据）。它每小时汇总以下数据，并按“安全 + 雪况”给华盛顿州各个野雪区域排序：

- NWAC 雪崩预报（avalanche.org API）：三个海拔带的危险等级、雪崩问题、bottom line
- NWS 天气（api.weather.gov）：新雪、雪线、阵风、云量、未来 72 小时降雪、预报员讨论
- WSDOT 山口路况和公路摄像头（需要免费的 access code）
- 气象站：NWAC 等站点的气温、风、雪深变化（通过 Synoptic Data，需要免费 token）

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
3. **Actions → Update data and deploy → Run workflow** 手动运行一次。完成后网址是 `https://<你的用户名>.github.io/<仓库名>/`。
4. 手机上用 Safari 或 Chrome 打开网址，选“添加到主屏幕”。

注意：公开仓库如果 60 天没有任何提交，GitHub 会自动停用定时任务。停用后去 Actions 页面点一下 Enable 就行。

### 本地运行

```bash
node --test test/*.test.mjs          # 单元测试
node scripts/build-data.mjs          # 生成 site/data/latest.json（可设置 WSDOT_ACCESS_CODE / SYNOPTIC_TOKEN 环境变量）
cd site && python3 -m http.server    # 打开 http://localhost:8000
```

## 改配置

所有区域都在 `config/zones.json`：

| 字段 | 含义 |
|---|---|
| `nwacZone` | 对应的 NWAC 预报分区名称 |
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
| 雪况 | 30% | 前一天 16 点到当天中午的预报降雪、气象站 72 小时雪深变化、雪线是否高过区域、白天气温 |
| 天气 | 15% | 白天最大阵风、云量、降水概率 |
| 路况车程 | 10% | 车程、雪链要求、封路 |

硬性上限：任何一层为“显著”时总分最多 54（谨慎）；为“高”及以上时最多 20（不推荐）；封路时最多 10。

76 分以上“推荐”，60–75 “可以考虑”，42–59 “谨慎”，更低“不推荐”。每天下午 3 点以后页面自动切换到显示明天和后天。

评分逻辑在 `scripts/lib.mjs` 的 `scoreZone()`，可以按自己的习惯改权重。
