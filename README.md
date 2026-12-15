# K-Translate 轻译

仿“沉浸式翻译”核心体验的轻量级 Chrome（Manifest V3）扩展，专注于 **纯 OpenAI 兼容自定义 LLM API**、**网页双语对照翻译** 与 **网页图片视觉翻译**。无账号体系、无会员付费、无冗余模块，API Key 仅保存在本地浏览器。

---

## 核心特性

### 1. 自定义 OpenAI 兼容 API
- **统一协议接入**：基于 `/v1/chat/completions` 与 `/v1/models`，兼容 OpenAI、DeepSeek、OpenRouter、SiliconFlow、Ollama 本地模型及各类中转/自建服务。
- **文本与视觉模型解耦**：支持维护多套模型配置（Profile），分别为 **网页文本/划词翻译** 与 **图片视觉翻译** 绑定不同模型（例如文本用高性价比小模型，图片用多模态 Vision 模型）。
- **实用调优能力**：支持在线拉取模型列表、一键「测试连接」（返回延迟与响应）、Temperature 调节、自定义 System Prompt，以及 `extraBody` 自定义 JSON 请求体（如填入 `{"enable_thinking": false}` 关闭推理模型的思考过程）。

### 2. 网页双语对照翻译
- **无损 DOM 注入**：不修改原文本节点，通过语义自定义节点 `<kt-trans>` 挂载译文，不破坏 React / Vue / Next.js 等 SPA 站点的事件绑定与超链接，一键恢复原文无残留。
- **智能过滤与提取**：提取常见块级及叶子文本容器，自动跳过 `<pre>`、`<code>`、`.notranslate`、`[translate="no"]`、可编辑区域、纯数字/URL，以及与目标语言一致的段落。
- **视口懒加载 + 流式回写**：通过 `IntersectionObserver` 提前一屏预加载，配合 `MutationObserver` 自动翻译动态新增内容；视口内段落按字符上限智能合批，经由长连接 Port (`kt-stream`) 走 SSE 流式分段渲染，离开页面或关闭翻译立即 `AbortController` 中止。
- **多种显示模式与样式**：支持 **双语对照 / 仅显示译文 / 仅原文** 三态即时切换，提供柔和弱化、虚线下划线、左侧引用条、浅色高亮 4 种译文样式。
- **本地缓存**：内置内存 + IndexedDB (`k-translate-cache`) 双层 LRU 缓存，相同文本与图片二次访问零 Token 消耗。

### 3. 网页图片视觉翻译
- **按需触发，控制成本**：默认不自动全页扫描图片，支持图片右上角悬停「译」角标、右键菜单「翻译此图片」、Popup 弹窗批量翻译当前可见图片（可配置最小触发宽高）。
- **绕过 CORS/CSP 与压缩预处理**：由 Background Service Worker 代理拉取跨域图片，并通过 `createImageBitmap` + `OffscreenCanvas` 缩放至设定长边（1024 / 1536 / 2048 px）并转码 JPEG 降低 Vision Token 消耗；SVG 等特殊图片自动回退至页面 `<canvas>` 栅格化。
- **原位文字替换 + 自动降级卡片**：
  - Vision 模型返回归一化 `bbox` 坐标与译文后，前端自动采样文本框周边边缘主色遮盖原文字，并按框体宽高自适应字号重排译文。
  - 当所选视觉模型未返回合法坐标、坐标越界或重叠度过高时，自动降级为图片旁的 **双语译文对照卡片**。
  - 译后支持在 **译图 / 卡片 / 原图** 三态间一键切换，支持复制全部译文、大图对照 Lightbox 查看及合成 PNG 译图导出下载。

### 4. 快捷交互与站点规则
- **Shadow DOM 悬浮球**：页面右侧可垂直拖拽悬浮球，样式完全隔离，单击切换整页翻译，悬停展开模式切换、可见图片翻译与单站停用入口。
- **轻量划词翻译**：选中网页文本后弹出「译」角标，点击即刻显示译文浮窗与一键复制。
- **Popup / 右键菜单 / 快捷键**：支持 `Alt+T` 一键翻译/恢复当前页（可在 `chrome://extensions/shortcuts` 自定义），支持配置「自动翻译域名」与「停用域名」列表。

---

## 常见 OpenAI 兼容服务商配置参考

| 服务商 / 方案 | Base URL 示例 | 推荐文本模型 | 推荐视觉模型 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| **OpenAI** | `https://api.openai.com/v1` | `gpt-4o-mini` | `gpt-4o` / `gpt-4o-mini` | 同时支持文本与 Vision |
| **DeepSeek** | `https://api.deepseek.com/v1` | `deepseek-chat` | — | 纯文本性价比高，图片建议另绑视觉模型 |
| **OpenRouter** | `https://openrouter.ai/api/v1` | `google/gemini-2.5-flash` | `google/gemini-2.5-flash` | 多模态坐标定位较准确 |
| **SiliconFlow（硅基流动）** | `https://api.siliconflow.cn/v1` | `Qwen/Qwen2.5-7B-Instruct` | `Qwen/Qwen2.5-VL-72B-Instruct` | 文本与 Qwen-VL 视觉可分别配置 |
| **Ollama 本地** | `http://127.0.0.1:11434/v1` | `qwen2.5:7b` | `qwen2.5vl:7b` | 本地端点 API Key 可留空 |
| **自定义中转 / vLLM** | `https://your-host/v1` | 按实际模型 ID 填写 | 按实际视觉模型 ID 填写 | 支持一键拉取 `/models` |

---

## 安装与使用

### 环境要求
- Node.js `>= 20`
- `pnpm`

### 1. 构建扩展

```bash
pnpm install
pnpm build
```

生产构建产物输出在 `.output/chrome-mv3/` 目录。

### 2. 在 Chrome 中加载

1. 打开 Chrome 地址栏输入 `chrome://extensions/`
2. 打开右上角 **开发者模式**
3. 点击 **加载已解压的扩展程序**，选择项目根目录下的 `.output/chrome-mv3`
4. 点击浏览器工具栏扩展图标进入 **设置**（或在扩展详情打开选项页）
5. 在 **模型与 API** 中选择预设或填写 Base URL、API Key 与 Model ID，点击 **测试连接** 验证通过后即可开始使用

---

## 开发与校验命令

```bash
# 启动开发模式（支持 WXT HMR）
pnpm dev

# TypeScript 类型检查
pnpm typecheck

# 运行 Vitest 单元测试
pnpm test

# 构建生产包 (.output/chrome-mv3)
pnpm build

# 打包发布用 zip 文件
pnpm zip
```

---

## 项目目录结构

```text
k-translate/
├── entrypoints/
│   ├── background.ts              # Service Worker：流式代理、图片抓取压缩、右键菜单、快捷键
│   ├── content/
│   │   ├── index.ts               # 内容脚本入口与 Shadow UI 挂载
│   │   ├── dom/                   # 语义段落提取、无损 <kt-trans> 渲染、懒加载与合批调度
│   │   ├── image/                 # 图片探测、底色采样、原位覆盖与卡片降级 UI
│   │   └── ui/                    # 右侧悬浮球、轻量划词翻译浮窗
│   ├── popup/                     # 扩展弹窗控制面板
│   └── options/                   # 模型、网页样式、图片参数、站点规则与缓存设置页
├── src/
│   ├── lib/
│   │   ├── llm/                   # OpenAI 兼容客户端、Prompt 构建、流式与 BBox 容错解析
│   │   ├── cache.ts               # IndexedDB + 内存双层 LRU 缓存
│   │   ├── messaging.ts           # 类型安全消息与长连接 Port 协议
│   │   └── storage.ts             # 配置 Schema、预设模板与存储订阅
│   └── styles/                    # Tailwind CSS 入口
├── tests/                         # Vitest 单元测试（解析器、客户端、DOM 提取器）
├── public/icon/                   # 扩展图标 (16/32/48/128)
└── wxt.config.ts                  # WXT 与 Manifest V3 配置
```

---

## 隐私与权限说明

- `storage`：在本地 `chrome.storage.local` 保存用户配置的 API 参数与偏好设置。
- `contextMenus` & `activeTab`：提供网页/图片/划词右键菜单及当前标签页交互控制。
- `<all_urls>`：允许 Background Service Worker 向用户配置的任意自定义 LLM 端点发请求，以及代为拉取目标网页中的跨域图片。
- **数据边界**：所有配置与 API Key 仅存储在本地浏览器，不会上传至任何第三方统计或中转服务；网页文本与图片仅在你主动触发翻译时发送至你配置的 LLM 接口。
