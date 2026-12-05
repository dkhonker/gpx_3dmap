# GPX 3D 轨迹地图

把 GPX 轨迹文件拖进浏览器，立刻生成一张**可旋转、可倾斜的 3D 地形轨迹图**。
纯静态页面，没有后端、没有构建步骤，**文件不会上传到任何服务器**。

**在线试用 → <https://lijianxiong.art/gpx_3dmap/>**

> 适合：行者 / 黑鸟 / Strava / Garmin / 两步路 等导出的 GPX，
> 把一年甚至几年的骑行、徒步轨迹叠在同一张 3D 地形上。

---

## 功能

- **拖放即用**：一次拖入多个 `.gpx` / `.xml`，自动叠图、自动取景
- **真 3D 地形**：DEM 高程 + 山体阴影 + 卫星影像，可调 28°–85° 倾角
- **三种滑杆**：倾角、方位、地形夸张（0.5×–3×），实时生效
- **轨迹管理**：列表里逐条显示 / 隐藏、点选看海拔剖面
- **自动配色**：三套配色（霓虹 / 柔和 / 大地色），按载入顺序分配
- **统计**：总里程、爬升、最高海拔、均速、时间跨度
- **导出**：一键截图 PNG、导出合并后的 GeoJSON
- **演示数据**：没有文件也能点「看示例」先看效果

## 本地预览

由于用了 ES Module，`file://` 直接打开会被浏览器的 CORS 拦住，起一个本地服务即可：

```bash
# 任选其一
python -m http.server 8000
npx serve .
```

然后打开 <http://localhost:8000>。

## 部署到 GitHub Pages

1. 新建仓库，把本目录所有文件推到 `main`
2. 仓库 **Settings → Pages → Build and deployment**
   - Source 选 `Deploy from a branch`
   - Branch 选 `main`，目录选 `/ (root)`
3. 等 1 分钟左右，访问 `https://<你的用户名>.github.io/<仓库名>/`

> 项目里包含 `.nojekyll`，避免 Jekyll 处理 `assets/` 下划线开头的文件。
>
> 想改用 **GitHub Actions** 发布的话：把 Source 切成 `GitHub Actions`，
> 再添加官方模板 `actions/upload-pages-artifact` + `actions/deploy-pages` 的工作流即可
> （两者不能混用：Source 选了分支，Actions 工作流就会部署失败）。

## 目录结构

```
.
├── index.html                 # 页面骨架与控件
├── assets/
│   ├── style.css              # 样式（深色主题）
│   ├── app.js                 # 地图、交互、图层逻辑
│   └── gpx-core.js            # GPX 解析 / 统计 / 抽稀 / 配色（无依赖）
├── .github/workflows/pages.yml
├── .nojekyll
└── README.md
```

## 数据与隐私

- 所有 GPX **只在浏览器内存里解析**，不存在任何上传逻辑
- 关掉页面后数据即消失（可再拖一次，或导出 GeoJSON 存档）
- 需要联网加载的只有三样：底图瓦片、高程瓦片、MapLibre 库

## 关于时间戳的一个坑

不少 App（尤其是**行者**）导出 GPX 时，会把**本地时间**直接写成 UTC（结尾带 `Z`），
导致任何按 UTC 解析的软件把时间整体偏移 8 小时（白天骑行显示成凌晨）。

页面里 **「时间」下拉框** 就是为这个准备的：

| 选项 | 行为 | 适用 |
|---|---|---|
| 按字面本地时间（默认） | 直接把 `16:05Z` 当成 16:05 显示 | 行者等把本地时间写成 Z 的文件 |
| 按 UTC 换算 | 真按 UTC → 本地时区换算 | 佳明、Strava 等规范导出 |

## 已知限制

- 需要 **WebGL**（MapLibre GL JS 4.x），很老的设备或禁用硬件加速的浏览器可能打不开
- 单文件建议 < 30 MB；点数很多时已自动抽稀（Douglas–Peucker，约 2 m 容差）
- 底图与高程来自公开服务（Esri / AWS Terrain Tiles），**个人使用没问题**，
  如果要做高流量站点，请换成自己的瓦片服务，并遵守各自的使用条款
- 地形夸张只影响观感，不改变实际高程数值

## 技术栈

- [MapLibre GL JS](https://maplibre.org/) — 3D 地形与矢量渲染
- 底图：Esri World Imagery / Light Gray Canvas
- 高程：AWS Terrain Tiles（Terrarium 编码）
- 解析与统计：自带的 `gpx-core.js`，零依赖

## License

MIT
