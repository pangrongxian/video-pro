# 《认知成长进化论》第四期成片质量检验报告

**项目主题**：《工资之外，你急需另一种赚钱的能力》  
**品牌主张**：认知成长进化论 · 看懂世界 · 洞察人性 · 进化人生  
**最终成片**：[output_high.mp4](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e04-income-beyond-salary/output_high.mp4)  
**独立封面**：[cover.png](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e04-income-beyond-salary/cover.png) · [cover.jpg](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e04-income-beyond-salary/cover.jpg)  
**工程目录**：[episode.json](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e04-income-beyond-salary/episode.json) · [hf-project](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e04-income-beyond-salary/hf-project/index.html)

---

## 一、全部交付物清单

1. **完整成片视频**：[output_high.mp4](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e04-income-beyond-salary/output_high.mp4)（`1920×1080` 16:9、`30/1 fps`、`H.264 High / yuv420p / bt709` `13.30 Mbps`、总码率 `13.50 Mbps`、`AAC LC 48kHz Stereo` `191.7 kbps`、时长 `369.500s` / `6m 09.5s`、`11,085` 帧、`595 MB`）
2. **独立 16:9 封面图**：[cover.png](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e04-income-beyond-salary/cover.png)（`1.5M`, `1920×1080`）及 [cover.jpg](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e04-income-beyond-salary/cover.jpg)（`326K`），由 [cover-project/index.html](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e04-income-beyond-salary/cover-project/index.html) 精准排版渲染
3. **完整旁白文案**：[narration_script.md](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e04-income-beyond-salary/narration_script.md)
4. **分段字幕与对齐数据**：[subtitles.srt](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e04-income-beyond-salary/assets/audio/subtitles.srt)（`214` 条词边界对齐短句字幕）及 [tts_meta.json](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e04-income-beyond-salary/assets/audio/tts_meta.json)（`totalDuration: 369.47s`）
5. **完整分镜及提示词清单**：[image_prompts.md](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e04-income-beyond-salary/image_prompts.md)（带时间轴对照）及 [prompts_copy.md](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e04-income-beyond-salary/prompts_copy.md)（`cover-bg` + `s01`–`s36` 初始风格一键复制版），以及 `36` 张 `2720×1530` 横版场景图（`assets/images/scene-01.jpg`–`scene-36.jpg`，原始 `.webp` 已保留于 `assets/images/_raw_webp/`）
6. **抖音发布标题、简介与标签**：[douyin_publish.md](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e04-income-beyond-salary/douyin_publish.md)

---

## 二、自动化门禁与实测结果

- **`hyperframes lint --json`**：`ok: true`, `errorCount: 0`, `warningCount: 1`（仅 `captions-layer.html` 895 行文件体积提示，`filesScanned: 40`, `unmountedCompositions: []`）。
- **`hyperframes validate --json`**：`ok: true`, `errors: []`, `warnings: []`, `contrastFailures: 0`, `contrastErrors: 0`, `contrastWarnings: 0`。
- **`hyperframes inspect --json`**：`ok: true`, `duration: 369.47`, `samples: 9`, `errorCount: 0`, `warningCount: 0`, `infoCount: 0`, `issueCount: 0`。
- **`hyperframes render --fps 30 --quality high --strict`**：退出码 `0` 完成 `11,085` 帧完整渲染封装（耗时 `52m 40.1s`）。
- **`ffprobe` & `ffmpeg volumedetect`**：实测 `1920×1080`、`30/1 fps`、`369.500s`，音轨响度 `mean_volume: -23.1 dB`、`max_volume: -3.1 dB`（全程无削波）。

---

## 三、成片抽帧实测核验

已完成 `output_high.mp4` 关键时间节点实录抽帧与封面视觉核验：
- **独立封面**（[cover.jpg](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e04-income-beyond-salary/cover.jpg)）：沿用第一至三期深蓝暗金品牌排版规范，白金双色主标题《工资之外，/ 你急需第二种赚钱能力》与副标题清晰居中位于人物上方留白区，未遮挡主体面部。
- **开场钩子**（`2.5s` / `s01`）：左上角品牌标识与大字钩子《工作十年 / 你赚钱的方式变过吗？》及底部字幕清晰对齐，无越界遮挡。
- **金句视觉**（`36.9s` / `s05` & `332.5s` / `s34`）：核心金句大字幕位于画面中上部留白处，与底部暖白/香槟金高亮字幕形成层次。
- **结构化数据卡片**（`205.0s` / `s21` & `258.6s` / `s26`）：S04 三阶段收入升级与 S05 30天行动计划卡片精准置于左上安全区，可读性强。
- **片尾落版**（`367.5s` / `s36`）：品牌徽标与《认知成长进化论 · 看懂世界 · 洞察人性 · 进化人生》完整呈现。
