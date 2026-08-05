# 软芯媒体创作 (Ruanxin Media Creation)

一站式 AI 创作平台，支持小说创作、有声书生成、漫剧制作。

## 功能特性

### 小说创作 (Novel)
从灵感构思到完整小说的 6 步工作流：灵感 → 世界观 → 角色 → 大纲 → 章节 → 写作。
- 流式 AI 写作
- 知识库注入
- Prompt 模板选择
- 选中文本编辑
- 批量生成
- 情感标注与摘要提取

### 有声书生成 (Audiobook)
小说→有声书流水线：文本分段 → 角色分析 → 音色生成 → 情感标注 → 批量 TTS 合成。
- AI 角色分析
- 语音克隆/设计
- 批量 TTS 合成
- 多角色支持

### 漫剧制作 (Videobook)
逐场景配图/视频并合成为视频或 PDF。
- AI 图片生成 (ComfyUI / Agnes AI)
- AI 视频生成
- 宫格排版 (单页/二分格/四宫格)
- 音频混流
- 剪映工程导出

### 画板模式 (Board)
React Flow 可视化节点编辑器，用于语音克隆和语音设计。

## 技术栈

- **前端**: React 19 + TypeScript + Vite 7 + @xyflow/react 12
- **后端**: Express 5 + TypeScript
- **桌面**: Electron 41 + electron-builder 26
- **AI 模型**: MiMo TTS, MiMo LLM, ComfyUI, Agnes AI

## 快速开始

```bash
# 安装依赖
npm install

# 复制环境配置
cp .env.example .env

# 启动开发环境
npm run dev
```

## 环境配置

在 `.env` 文件中设置：

- `MIMO_API_KEY` — MiMo API 密钥
- `PORT` — 服务器端口 (默认 3001)

可选配置：
- `MIMO_DATA_DIR` — 数据存储目录
- `MIMO_STATIC_DIR` — 静态文件目录
- `MIMO_NO_AUTO_LISTEN` — 禁止自动启动服务器

## 项目结构

```
src/
├── App.tsx                    # 前端主组件
├── main.tsx                   # React 入口
├── styles.css                 # 全局样式
├── types/
│   └── novel.ts               # 类型定义
└── components/
    ├── novel/                 # 小说创作模块
    └── videobook/             # 漫剧制作模块

server/
├── index.ts                   # Express 服务器
├── routes/                    # API 路由
├── services/                  # 业务逻辑
└── comfyui/                   # ComfyUI/AI 后端
```

## 常用命令

| 命令 | 说明 |
|------|------|
| `npm run dev` | 启动完整开发环境 |
| `npm run dev:client` | 仅启动前端 |
| `npm run dev:server` | 仅启动后端 |
| `npm run build` | 生产构建 |
| `npm run electron` | 构建并启动 Electron |

## 开源协议

本项目采用 [CC BY-NC-SA 4.0](LICENSE) 协议。

**您可以：**
- 自由使用、复制、分发本软件
- 修改和创建衍生作品

**条件：**
- 必须署名（包含仓库名 `ruanxin-media-creation` 和作者名）
- 禁止商业用途
- 衍生作品必须使用相同协议

**商业使用：** 如需商业使用，请联系作者获取授权。

## 合作与定制

欢迎开发者、组织和企业联系合作与服务定制。

- 问题反馈：[Issues](https://github.com/你的用户名/ruanxin-media-creation/issues)
- 商务合作：请通过 Issues 或邮件联系

## 致谢

- [MiMo TTS Studio](https://github.com/Chentx1243/mimo-tts-studio) - 本项目基于此开源项目扩展
- [MiMo AI](https://mimo.ai/) - TTS 和 LLM 模型
- [ComfyUI](https://github.com/comfyanonymous/ComfyUI) - AI 图片/视频生成
- [Agnes AI](https://agnes-ai.com/) - 在线 AI 生成服务
- [React Flow](https://reactflow.dev/) - 可视化节点编辑器
