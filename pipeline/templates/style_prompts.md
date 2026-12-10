# 统一画风提示词规范（品牌升级版）

基于 `brand.json` 定义，所有分镜由 Gemini Pro 生图时统一遵循以下结构：

## 1. 固定画风前缀（Style Prefix）
```text
Modern graphic novel comic illustration, bold crisp black ink linework, dramatic crimson-red and warm gold rim lighting around the subject, high-contrast cel-shaded shadows, atmospheric deep space navy (#07162E) and electric tech blue (#2F80ED) color-blocked background with subtle golden (#D6A94A) light accents, cinematic 16:9 widescreen composition, clean illustration with absolutely NO text, NO letters, NO numbers, NO speech bubbles, NO watermarks.
```

## 2. 分镜构成公式
`[Style Prefix] + [主体人物/意象动作] + [情绪与光影隐喻] + [镜头景别]`

## 3. 避坑规则
1. **禁止让 AI 画文字**：一切数据卡片、章节角标、重点数字、对比标签由 HyperFrames HTML/SVG 图层渲染，彻底杜绝 AI 错字或乱码。
2. **构图留白**：底部约 20% 区域尽量保持暗调或非关键信息，留给底部居中的字幕。
3. **画幅比例**：默认统一使用 **16:9 横屏（1920×1080）**；若需竖屏分发再单独传 `resolution: { width: 1080, height: 1920 }`。

## 4. 电影感横屏思想短片风格（`styleMode: "cinematic"`）
```text
High-craft anime film illustration blended with atmospheric cinematic realism, Makoto Shinkai & film-noir lighting aesthetic, deep space navy (#0A1628) and graphite black (#12151C) shadows, warm champagne-gold (#D8B878) key/rim lighting, shallow depth of field, calm darker upper-center and lower 20% for 16:9 subtitle legibility, consistent protagonist appearance across shots, strictly NO text, NO letters, NO numbers, NO watermarks, NO distorted hands or extra fingers.
```
