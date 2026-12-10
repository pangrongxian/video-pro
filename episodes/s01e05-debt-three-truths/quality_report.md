# 《认知成长进化论》第五期成片质量检验报告

**项目主题**：《如果你现在负债累累，一定要尽早明白这三个道理》  
**品牌主张**：认知成长进化论 · 看懂世界 · 洞察人性 · 进化人生  
**最终成片**：[output_high.mp4](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e05-debt-three-truths/output_high.mp4)  
**工程目录**：[episode.json](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e05-debt-three-truths/episode.json) · [hf-project](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e05-debt-three-truths/hf-project/index.html)

---

## 一、全部交付物清单

1. **完整成片视频**：[output_high.mp4](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e05-debt-three-truths/output_high.mp4)（`1920×1080` 16:9、`30/1 fps`、`H.264 High / yuv420p / bt709` `13.14 Mbps`、总码率 `13.33 Mbps`、`AAC LC 48kHz Stereo` `191.9 kbps`、时长 `508.933s` / `8m 28.9s`、`15,268` 帧、`809.0 MB` / `848,326,047` 字节）
2. **完整旁白文案**：[narration_script.md](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e05-debt-three-truths/narration_script.md)
3. **分段字幕与对齐数据**：[subtitles.srt](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e05-debt-three-truths/assets/audio/subtitles.srt)（`295` 条词边界对齐短句字幕，`0` 格式错误、`0` 超长行）及 [tts_meta.json](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e05-debt-three-truths/assets/audio/tts_meta.json)（`totalDuration: 508.927s`）
4. **完整分镜及提示词清单**：[image_prompts.md](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e05-debt-three-truths/image_prompts.md)（含六章节 36 幕明细表与时间轴对照）及 [prompts_copy.md](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e05-debt-three-truths/prompts_copy.md)（美式成人动画电影 × 现代图像小说写实风格、多元角色，`36` 张 `2720×1530` 横版原图 `scene-01.jpg`–`scene-36.jpg`，原始 `.webp` 已保留于 `assets/images/_raw_webp/`；用户自制封面 `EP5.png` 原封保留于 `assets/images/`）
5. **知识边界与事实核验说明**：[fact_check_sources.md](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e05-debt-three-truths/fact_check_sources.md)
6. **抖音发布标题、简介与标签**：[douyin_publish.md](file:///Users/rongxianpang/Desktop/video-pro/episodes/s01e05-debt-three-truths/douyin_publish.md)
7. **历史选题库归档**：[s01e05-如果你现在负债累累，一定要尽早明白这三个道理.md](file:///Users/rongxianpang/Desktop/video-pro/topics/s01e05-如果你现在负债累累，一定要尽早明白这三个道理.md) · [topics/README.md](file:///Users/rongxianpang/Desktop/video-pro/topics/README.md)

---

## 二、自动化门禁与实测结果

- **`hyperframes lint --json`**：`ok: true`, `errorCount: 0`, `warningCount: 1`（仅 `captions-layer.html` 1219 行文件体积建议提示，`filesScanned: 40`, `unmountedCompositions: []`）。
- **`hyperframes check --json`**：`ok: true`, `runtime.errorCount: 0`, `layout.errorCount: 0`（9 个时间采样点 `totalIssueCount: 0`）, `contrast.checked: 15, passed: 15`, `audio.ok: true`。
- **`hyperframes render --fps 30 --quality high --strict`**：双进程硬件加速抓取 + 编码封装，退出码 `0` 完成 `15,268` 帧渲染封装（总耗时 `80m 15.0s`）。
- **`ffprobe` & `ffmpeg volumedetect`**：实测 `1920×1080`、`30/1 fps`、`508.933s`，音轨响度 `mean_volume: -23.1 dB`、`max_volume: -3.6 dB`（全程无削波）。

---

## 三、成片抽帧实测核验

已完成 `output_high.mp4` 关键时间节点实录抽帧审阅：
- **开场钩子**（`2.20s` / `s01`）：无片头铺垫直接切入黎明昏暗出租屋情境，大字幕《负债累累，甚至走投无路 / 先别急着翻身》与底部字幕对齐清晰。
- **第一道理章节卡**（`97.99s` / `s08`）：左上《第一道理 · 学会自救 / 别再逃避，亲手拿回人生的主动权》卡片干净置于暗调墙面区域，未遮挡人物面部。
- **第二道理金句**（`258.12s` / `s19`）：《AI不是印钞机 / 互联网也不是提款机》清晰突出，无乱码、无多余文字。
- **第三道理警示金句**（`351.65s` / `s25`）：红光诱惑通道与清晰主路对比鲜明，大字幕《当一个人已经承受不起损失时 / 最该远离让你承担更大风险的机会》居中清晰。
- **四步行动清单卡片**（`392.80s` / `s28`）：左上《行动清单 · 01 / 04》与方格账本特写贴合严密。
- **片尾品牌落版**（`507.43s` / `closing`）：金色脑树徽标与《认知成长进化论 · 看懂世界 · 洞察人性 · 进化人生》平稳居中落版于朝阳滨河步道远景之上。
