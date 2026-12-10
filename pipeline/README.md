# 认知成长进化论 · 代码驱动全自动视频生产流水线

基于 **HyperFrames + edge-tts + Gemini Pro 分镜 + FFmpeg** 的横屏 16:9 认知科普视频量产流水线。

## 目录结构

```text
video-pro/
├── pipeline/
│   ├── brand.json                  # 品牌色板、免责角标、TTS 默认音色与统一画风前缀
│   ├── schema/episode.schema.json  # 单集结构化剧本 Schema
│   ├── templates/style_prompts.md  # Gemini Pro 统一画风提示词规范
│   └── scripts/
│       ├── prepare_images.py       # 自动把 s01.webp/.png 无损归档并规范化为 scene-01.jpg (2160x1215/1920x1080)
│       ├── synthesize_tts.py       # edge-tts 并发配音 (x6) + SHA1 内容缓存 + WordBoundary 对齐
│       ├── gen_bgm.py              # 离线认知氛围 BGM 合成（也支持自定义 mp3/wav）
│       ├── build_composition.mjs   # 自动生成 HyperFrames 工程 (用于 Studio 预览与 lint/check)
│       ├── render_fast.mjs         # 极速混合渲染引擎 (Chrome 透明字牌 + FFmpeg VideoToolbox 硬件加速)
│       └── run_episode.sh          # 一键执行：图规整 → 配音 → 配乐 → 合成 → 质检 (→ 默认 fast 渲染)
└── episodes/
    └── ep01-repeat-yesterday/      # 单集目录
        ├── episode.json            # 剧本与高亮词配置
        ├── assets/images/          # 分镜图片 (scene-01.png ...)
        ├── assets/audio/           # 自动生成的 narration.wav / bgm.wav / tts_meta.json
        └── hf-project/             # 自动生成的标准 HyperFrames 工程
```

## 日更操作流程（新增一集）

1. **创建单集目录与剧本**：
   - 复制 `episodes/ep01-repeat-yesterday/episode.json` 到 `episodes/ep02-xxx/episode.json`。
   - 填写 `hookTitleLines`（开场 2 行大字钩子）、每幕 `image` 文件名、`motion`（`zoom_in` / `zoom_out` / `pan_left` / `pan_right` / `drift_up`）、可选矢量角标 `overlay`，以及每句口播的 `text` 和需放大变黄的 `highlights`。
2. **生成统一画风分镜图**：
   - 先为每集输出 `prompts_copy.md`（按 `s01`–`sNN` 一图一纯英文提示词代码块排版，不含中文旁白干扰），供用户在网页版 Gemini（开启「图片」+「16:9」）逐条一键复制生成高清 16:9 分镜图并保存至 `episodes/<episode-id>/assets/images/`。
3. **一键生成 HyperFrames 工程并质检**：
   ```bash
   ./pipeline/scripts/run_episode.sh episodes/ep02-xxx
   ```
   （支持 `styleMode: "comic"` 与 `"cinematic"` 三层电影感字幕模式，以及 `--episode <file.json>` 指定剧本文件。）
4. **在 Studio 中预览与微调（可选）**：
   ```bash
   PATH="/Users/rongxianpang/Desktop/video-project/bin:$PATH" npx hyperframes preview episodes/ep02-xxx/hf-project
   ```
5. **渲染导出成片 MP4**（默认 `fast` 引擎走 Chrome 字牌 + FFmpeg `h264_videotoolbox` 硬件加速，全片提速约 4–7 倍；如需逐帧浏览器渲染可加 `--engine hyperframes`）：
   ```bash
   ./pipeline/scripts/run_episode.sh episodes/ep02-xxx --render --quality high
   ```

## 音色与曲库热插拔

- **切换配音音色**：在 `episode.json` 或 `brand.json` 中修改 `voice`（例如 `zh-CN-YunyangNeural`、`zh-CN-YunjianNeural`、`zh-CN-YunxiNeural`）。后续若接入 MiniMax / Fish Audio / HeyGen，只需让对应合成脚本输出同等格式的 `narration.wav` + `tts_meta.json` 即可无缝替换。
- **使用自定义 BGM**：在 `episode.json` 中设置 `"bgm": { "mode": "file", "file": "assets/audio/custom_bgm.mp3" }`。
