# 《认知成长进化论》第二期成片质量检验报告

**项目主题**：为什么你越讲道理，别人越不愿意听？  
**账号栏目**：认知成长进化论 · 思想解读 · 人性洞察  
**成品路径**：[output_high.mp4](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e02-why-logic-fails/output_high.mp4)  
**工程配置**：[episode.json](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e02-why-logic-fails/episode.json) · [hf-project](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e02-why-logic-fails/hf-project/index.html)

---

## 一、交付物清单与技术规格

| 交付项 | 文件路径 | 规格与实测结果 |
|---|---|---|
| 成片视频 | [output_high.mp4](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e02-why-logic-fails/output_high.mp4) | `1920×1080` (16:9)，`30/1 fps`，`H.264 High (yuv420p/bt709)` `10.66 Mbps`（总码率 `10.86 Mbps`），`AAC 48kHz Stereo` `191.5 kbps`，总时长 `418.667s`（`6m 58.7s`，`12560` 帧），文件大小 `541.9 MB` (`568,251,435` 字节) |
| 剧集脚本 | [episode.json](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e02-why-logic-fails/episode.json) | `styleMode: "cinematic"`，完整保留第一至第六幕全部旁白，共 `35` 个独立分镜场景 + `3.5s` 品牌落版收尾卡 |
| 分镜素材 | `assets/images/scene-01.jpg` – `scene-35.jpg` | 共 `35` 张 `2720×1530` (16:9) 电影感场景图（含对 `s02/s12/s15/s19/s20/s21` 原图黑边进行居中无损裁切处理），涵盖中年夫妻、年轻职场人、老年父母、独处人物及城市空镜 |
| 提示词清单 | [image_prompts.md](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e02-why-logic-fails/image_prompts.md) & [prompts_copy.md](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e02-why-logic-fails/prompts_copy.md) | 含时间戳与旁白对照版，以及 `s01`–`s35` 一图一纯英文代码块一键复制版 |
| 中文旁白 | [narration.wav](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e02-why-logic-fails/assets/audio/narration.wav) | `35M`，`418.64s`，`zh-CN-YunjianNeural`（`rate: "+4%"`, `pitch: "-4Hz"`，自然语速与认知停顿） |
| 电影感配乐 | [bgm.wav](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e02-why-logic-fails/assets/audio/bgm.wav) | `35M`，`418.64s` 动态叙事配乐弧线（氛围铺底 → 钢琴与弦乐 → 脉冲推进 → 温暖收束） |
| 字幕与对齐数据 | [subtitles.srt](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e02-why-logic-fails/assets/audio/subtitles.srt) & [tts_meta.json](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e02-why-logic-fails/assets/audio/tts_meta.json) | `225` 条词边界对齐字幕，全部单行 `<= 16` 字，零格式或断词错误 |

---

## 二、自动化门禁与音画质检结果

### 1. HyperFrames 工程检查
- **`hyperframes lint --json`**：`ok: true`, `errorCount: 0`, `warningCount: 1`（仅 `captions-layer.html` 单文件行数建议提示，`unmountedCompositions: []`, `filesScanned: 39`）。
- **`hyperframes validate --timeout 15000 --json`**：`ok: true`, `errors: []`, `warnings: []`, `contrast: 16`, `contrastFailures: 0`, `contrastErrors: 0`, `contrastWarnings: 0`（已为左上角品牌标识添加自适应柔光暗角衬底，确保亮天空场景 `376.777s` 亦达 WCAG AA 对比度标准）。
- **`hyperframes inspect --json`**：`ok: true`, `duration: 418.641`, `samples: 9`, `errorCount: 0`, `warningCount: 0`, `infoCount: 0`, `issueCount: 0`。
- **`hyperframes render --fps 30 --quality high --strict`**：开启分段缓存续渲模式（`HF_SEGMENTED_CAPTURE=true --resume`），退出码 `0` 完成 `5/5` 分段共计 `12,560` 帧捕获、编码与封装。

### 2. 成片音画与内容实测复核
- **技术规格（`ffprobe`）**：`1920×1080`、`30/1 fps`、`h264 (High)` `yuv420p` `bt709`、`aac (LC)` `48000 Hz stereo`、`duration: 418.667s`、`nb_frames: 12560`。
- **响度测试（`ffmpeg volumedetect`）**：`mean_volume: -23.3 dB`、`max_volume: -3.5 dB`，人声突出清晰、配乐不喧宾夺主、全程无削波。
- **全片音画与关键帧实录审阅**：通过提取 `2.0s / 95.0s / 246.5s / 317.0s / 416.8s` `1920×1080` 原画帧与 `6m58s` 完整视频回放核验：
  - 开场前 3 秒直接进入主题大字钩子；
  - 35 幕跨年龄、性别、职业场景及生活细节空镜交替衔接流畅，全程无黑边、无静止卡顿、无乱码文字或畸形手指；
  - 核心大字幕与底部解说字幕严格匹配旁白时间轴，落点避开人物面部关键区域；
  - 结尾保留 `3.5s` 品牌落版收尾卡，完整实现“看懂世界 · 洞察人性 · 进化人生”品牌收束。

---

## 三、结论

第二期成片 [output_high.mp4](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e02-why-logic-fails/output_high.mp4) 已全面通过自动化门禁与人工音画全片复核，可直接预览审阅并发布。
