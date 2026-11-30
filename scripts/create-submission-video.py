"""Create a clearly labeled UI walkthrough from existing product screenshots.

Run from the repository root with the project's Playwright environment:
    .venv/Scripts/python.exe scripts/create-submission-video.py
"""

from __future__ import annotations

import base64
import html
from pathlib import Path
import shutil
import subprocess
import tempfile

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS = ROOT / "artifacts"
OUT = ROOT / "参赛材料" / "Fanzy-Reach-Studio-界面演示.mp4"
DISCLAIMER = "产品界面与功能流程展示 · 非真实平台发布录屏"

SLIDES = [
    {
        "seconds": 10,
        "eyebrow": "PRODUCT OVERVIEW / 01",
        "title": "Fanzy Reach Studio",
        "subtitle": "让多平台内容准备与发布，\n回到同一张桌面工作台。",
        "bullets": ["素材管理", "AI 文案辅助", "平台草稿与结果追踪"],
        "image": "publish-preview.png",
    },
    {
        "seconds": 14,
        "eyebrow": "THE PROBLEM / 02",
        "title": "一组作品，\n反复准备很多次",
        "subtitle": "面向同时经营多个海外平台的视觉创作者。",
        "bullets": ["素材在文件夹中反复查找与上传", "标题、正文和标签要逐个平台调整", "草稿、排程和结果分散，容易漏发或重发"],
        "cards": ["素材分散", "文案重复", "状态不清"],
    },
    {
        "seconds": 16,
        "eyebrow": "ASSET WORKFLOW / 03",
        "title": "素材集中管理，\n编辑保留原图",
        "subtitle": "从本地素材库出发，为不同平台准备画面。",
        "bullets": ["导入图片和视频，生成预览并识别重复素材", "按名称、标签与收藏找回旧作品", "裁剪、旋转与文字水印另存为新素材"],
        "image": "image-editor.png",
    },
    {
        "seconds": 16,
        "eyebrow": "AI COPY / 04",
        "title": "AI 给候选，\n创作者做决定",
        "subtitle": "图片或视频封面经后端用于文案生成。",
        "bullets": ["风格模板可指定语气、受众与禁用词", "统一文案与平台独立文案可组合使用", "候选、翻译与缩短均需人工校对后保存"],
        "cards": ["所选素材", "DeepSeek 候选", "人工校对", "平台草稿"],
        "cards_note": "功能流程示意；此画面不代表一次实时 AI 调用。",
    },
    {
        "seconds": 16,
        "eyebrow": "CONTENT CALENDAR / 05",
        "title": "把内容计划，\n放到周与月视图",
        "subtitle": "按平台与账号查看排期，调整未提交任务日期。",
        "bullets": ["聚合多个平台的草稿和计划", "按日期查看当天完整任务", "保存排期后，仍需到发布队列提交"],
        "image": "calendar-month.png",
    },
    {
        "seconds": 16,
        "eyebrow": "PLATFORM ACCOUNTS / 06",
        "title": "同一平台，\n也能管理多个账号",
        "subtitle": "草稿绑定目标账号，登录环境彼此独立。",
        "bullets": ["六个平台可分别配置账号", "同平台多个账号使用独立 Chrome 配置", "发布前检查登录与验证状态"],
        "image": "accounts.png",
    },
    {
        "seconds": 16,
        "eyebrow": "PUBLISH PREVIEW / 07",
        "title": "提交之前，\n先看见内容呈现",
        "subtitle": "模拟帖子预览帮助检查图片顺序与文案。",
        "bullets": ["支持 Instagram、X、Pinterest、TikTok、Bluesky、Facebook", "图片可调整顺序，再保存到草稿", "预览只是样式模拟，不会触发发布"],
        "image": "publish-preview.png",
    },
    {
        "seconds": 14,
        "eyebrow": "RESULTS / 08",
        "title": "发布结果，\n有清楚的状态",
        "subtitle": "最终提交前保存检查点，结果不明时先核对。",
        "bullets": ["成功、已排程与待确认分别记录", "日志和失败截图帮助定位问题", "只有获得明确证据，才将任务标为成功"],
        "cards": ["发布成功", "平台已排程", "结果待确认"],
        "cards_note": "状态设计说明；此画面不包含真实平台发布结果。",
    },
    {
        "seconds": 10,
        "eyebrow": "TRY THE DEMO / 09",
        "title": "下载并体验 Demo",
        "subtitle": "Fanzy Reach Studio · Release 0.21",
        "bullets": ["github.com/707873750/fanzy-reach-studio/releases/tag/0.21", "实际平台发布需要 Google Chrome 与个人平台账号", "AI 功能需要可用的后端服务与账号"],
        "cards": ["产品介绍", "个人构建说明", "Demo 下载"],
    },
]


def image_uri(filename: str) -> str:
    data = (ARTIFACTS / filename).read_bytes()
    return "data:image/png;base64," + base64.b64encode(data).decode("ascii")


def render_html(slide: dict, number: int) -> str:
    title = "<br>".join(html.escape(part) for part in slide["title"].split("\n"))
    subtitle = "<br>".join(html.escape(part) for part in slide["subtitle"].split("\n"))
    bullets = "".join(f"<li>{html.escape(item)}</li>" for item in slide["bullets"])
    if "image" in slide:
        visual = f'<div class="screen"><img src="{image_uri(slide["image"])}" alt="产品界面截图"></div>'
    else:
        cards = "".join(f'<div class="diagram-card">{html.escape(item)}</div>' for item in slide["cards"])
        visual = f'<div class="diagram"><div class="diagram-cards">{cards}</div><p>{html.escape(slide.get("cards_note", "一个工作流，串起内容准备与结果核对。"))}</p></div>'
    return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
    <style>
      *{{box-sizing:border-box}}html,body{{width:1920px;height:1080px;margin:0;overflow:hidden}}
      body{{font-family:'Microsoft YaHei','PingFang SC','Segoe UI',sans-serif;color:#f5f7ff;
        background:radial-gradient(circle at 92% 8%,#6052a9 0,transparent 27%),linear-gradient(125deg,#11182b,#202449 63%,#333267)}}
      body:before{{content:'';position:absolute;width:900px;height:900px;right:-270px;top:-400px;border:1px solid #ffffff18;border-radius:50%;box-shadow:0 0 0 115px #ffffff08,0 0 0 240px #ffffff06}}
      .top{{position:absolute;left:94px;right:94px;top:60px;display:flex;justify-content:space-between;align-items:center;font-size:21px;letter-spacing:.14em;font-weight:700;color:#bbc3e9}}
      .brand{{color:#fff}}.content{{position:absolute;left:94px;right:94px;top:180px;bottom:140px;display:grid;grid-template-columns:665px 1fr;gap:65px}}
      .copy{{align-self:center}}.eyebrow{{font-size:20px;font-weight:800;letter-spacing:.16em;color:#a99cff}}
      h1{{font-size:70px;line-height:1.18;letter-spacing:-.04em;margin:22px 0 25px}}.subtitle{{font-size:29px;color:#e2e5fa;line-height:1.65;margin:0 0 33px}}
      ul{{list-style:none;padding:0;margin:0}}li{{position:relative;padding-left:30px;margin:14px 0;font-size:24px;line-height:1.6;color:#d5dbee;overflow-wrap:anywhere}}
      li:before{{content:'';position:absolute;left:2px;top:15px;width:12px;height:12px;border-radius:4px;background:#9c83fa}}
      .screen{{align-self:center;width:100%;height:690px;padding:16px;border:1px solid #ffffff35;border-radius:27px;background:#141726;box-shadow:0 35px 75px #06091975}}
      .screen img{{display:block;width:100%;height:100%;object-fit:contain;object-position:center;border-radius:13px}}
      .diagram{{align-self:center;display:flex;flex-direction:column;justify-content:center;height:660px;padding:56px;border:1px solid #ffffff35;border-radius:27px;background:#ffffff0d;box-shadow:0 35px 75px #0609194f}}
      .diagram-cards{{display:grid;grid-template-columns:repeat(2,1fr);gap:22px}}.diagram-card{{display:flex;align-items:center;justify-content:center;min-height:165px;padding:24px;text-align:center;font-size:32px;font-weight:800;border:1px solid #b9adff6b;border-radius:20px;background:linear-gradient(135deg,#5348a9a8,#7662c759)}}
      .diagram p{{font-size:23px;line-height:1.6;color:#c9d2ea;margin:28px 0 0}}
      .bottom{{position:absolute;left:94px;right:94px;bottom:53px;display:flex;justify-content:space-between;align-items:center;padding-top:23px;border-top:1px solid #ffffff3b;color:#c9d0e8;font-size:20px}}
      .badge{{padding:8px 15px;border:1px solid #e2c8ff8a;border-radius:999px;background:#6a4da968;color:#f4e9ff;font-size:17px;font-weight:700}}
    </style></head><body><div class="top"><span class="brand">FANZY REACH STUDIO</span><span>PRODUCT DEMO / 2026</span></div>
    <main class="content"><div class="copy"><div class="eyebrow">{html.escape(slide["eyebrow"])}</div><h1>{title}</h1><p class="subtitle">{subtitle}</p><ul>{bullets}</ul></div>{visual}</main>
    <footer class="bottom"><span class="badge">{html.escape(DISCLAIMER)}</span><span>{number:02d} / {len(SLIDES):02d}</span></footer></body></html>"""


def make_video() -> None:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("ffmpeg is required to create the video")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="fanzy-submission-video-") as temp_name:
        frames = Path(temp_name).resolve()
        temp_root = Path(tempfile.gettempdir()).resolve()
        if temp_root not in frames.parents:
            raise RuntimeError("Temporary frame directory escaped the system temp folder")
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(channel="chrome", headless=True)
            page = browser.new_page(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)
            for index, slide in enumerate(SLIDES, start=1):
                page.set_content(render_html(slide, index), wait_until="load")
                page.screenshot(path=str(frames / f"slide-{index:02d}.png"))
            browser.close()
        inputs: list[str] = []
        for index, slide in enumerate(SLIDES, start=1):
            inputs.extend(["-loop", "1", "-framerate", "24", "-t", str(slide["seconds"]), "-i", str(frames / f"slide-{index:02d}.png")])
        fade = 0.7
        filters = []
        offset = SLIDES[0]["seconds"] - fade
        previous = "[0:v]"
        for index in range(1, len(SLIDES)):
            output = f"[v{index}]"
            filters.append(f"{previous}[{index}:v]xfade=transition=fade:duration={fade}:offset={offset:.1f}{output}")
            previous = output
            if index < len(SLIDES) - 1:
                offset += SLIDES[index]["seconds"] - fade
        filters.append(f"{previous}format=yuv420p[out]")
        command = [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", *inputs, "-filter_complex", ";".join(filters), "-map", "[out]", "-c:v", "libx264", "-preset", "medium", "-crf", "23", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(OUT)]
        subprocess.run(command, check=True)
    print(OUT)


if __name__ == "__main__":
    make_video()
