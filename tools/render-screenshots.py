#!/usr/bin/env python3
"""Render the three entry screenshots from out/board.json with PIL.

Fallback for machines with no usable browser: draws the same board, detail
and filtered views the dashboard shows, from the same generated data.
Prefer real browser screenshots of dashboard/index.html when available.
"""
import json, textwrap
from PIL import Image, ImageDraw, ImageFont

W, H = 1440, 900
BG, PANEL, LINE = (11, 15, 20), (18, 25, 34), (34, 48, 65)
INK, MUT, ACC, GRN, RED, BLU = (232, 238, 244), (147, 165, 184), (255, 180, 84), (61, 220, 151), (255, 107, 107), (92, 200, 255)
F = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FB = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
def font(size, bold=False): return ImageFont.truetype(FB if bold else F, size)
def money(n):
    if n >= 1e9: return f"${n/1e9:.2f}B"
    if n >= 1e6: return f"${n/1e6:.1f}M"
    if n >= 1e3: return f"${n/1e3:.0f}K"
    return f"${n}"

rows = json.load(open("out/board.json"))["rows"]
data = json.loads(open("out/data.js").read().removeprefix("window.RADAR=").rstrip(";\n"))
cal = data["calibration"]

def header(d, subtitle):
    d.ellipse([28, 26, 44, 42], fill=ACC)
    d.text((56, 20), "LAUNCH RADAR", font=font(30, True), fill=INK)
    d.text((28, 62), subtitle, font=font(16), fill=MUT)
    stats = [(f"{len(rows)} protocols ranked", "every rankable pre-token protocol"),
             ("40 / 40 watchlist", "full coverage"),
             (money(sum(r['implied_value_usd'] for r in rows)), "combined implied value"),
             (f"{cal['comps']} traded comps", "price the board")]
    x = 28
    for big, small in stats:
        d.rounded_rectangle([x, 96, x + 330, 158], 10, fill=PANEL, outline=LINE)
        d.text((x + 16, 106), big, font=font(21, True), fill=ACC)
        d.text((x + 16, 134), small, font=font(12), fill=MUT)
        x += 346
    d.text((28, 172),
           f"implied = TVL x category multiple x momentum x maturity x breadth   |   "
           f"global multiple {cal['global_multiple']}x, median miss {cal['median_fold_error']}x, "
           f"R2 {cal['loglog_r2']} — ranges shown, not false precision",
           font=font(14), fill=BLU)

def board_img(path, shown, title, subtitle, detail=None):
    img = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(img)
    header(d, subtitle)
    d.text((28, 202), title, font=font(19, True), fill=INK)
    cols = [(28, "#"), (70, "Protocol"), (330, "Category"), (520, "TVL"),
            (610, "7d"), (690, "Implied value"), (830, "Range"), (1010, "Farm")]
    if detail: cols = cols[:7]
    for x, t in cols: d.text((x, 236), t.upper(), font=font(12, True), fill=MUT)
    y = 264
    for r in shown[:13]:
        d.line([28, y - 6, 1040 if detail else 1412, y - 6], fill=(24, 34, 47))
        d.text((28, y), str(r["rank"]), font=font(15, True), fill=MUT)
        name = r["name"][:19] + (" [watch]" if r["watchlist"] else "")
        d.text((70, y), name, font=font(15, True), fill=INK)
        d.text((330, y), (r["category"] or "-")[:24], font=font(14), fill=INK)
        d.text((520, y), money(r["tvl_usd"]), font=font(14), fill=INK)
        ch = r["change_7d"]
        d.text((610, y), "-" if ch is None else f"{ch:+.1f}%",
               font=font(14), fill=MUT if ch is None else (GRN if ch >= 0 else RED))
        d.text((690, y), money(r["implied_value_usd"]), font=font(15, True), fill=ACC)
        d.text((830, y), f"{money(r['implied_low_usd'])}-{money(r['implied_high_usd'])}",
               font=font(13), fill=MUT)
        if not detail:
            d.rounded_rectangle([1010, y - 2, 1052, y + 22], 7, fill=(18, 53, 40) if r["farm_score"] >= 60 else (29, 44, 61))
            d.text((1019, y), str(r["farm_score"]), font=font(14, True), fill=GRN if r["farm_score"] >= 60 else BLU)
            d.text((1075, y), ", ".join(r["chains"][:3])[:42], font=font(13), fill=MUT)
        y += 46
    if detail:
        r = detail; x = 1075
        d.rectangle([x - 18, 202, W - 20, H - 24], fill=(15, 21, 30), outline=LINE)
        d.text((x, 218), r["name"][:24], font=font(23, True), fill=INK)
        d.text((x, 252), f"#{r['rank']} · {r['category']} · {r['slug']}", font=font(13), fill=MUT)
        kv = [("Implied value", money(r["implied_value_usd"])),
              ("Range", f"{money(r['implied_low_usd'])} - {money(r['implied_high_usd'])}"),
              ("TVL", money(r["tvl_usd"])), ("Farm score", f"{r['farm_score']} / 100")]
        yy = 288
        for k, v in kv:
            d.text((x, yy), k.upper(), font=font(11), fill=MUT)
            d.text((x, yy + 16), v, font=font(18, True), fill=ACC if k == "Implied value" else INK)
            yy += 54
        d.text((x, yy + 4), "SHOW THE WORKING", font=font(13, True), fill=ACC)
        m = r["model"]
        work = (f"{money(r['tvl_usd'])} TVL x {m['multiple']}x multiple\n"
                f"x {m['momentum']} momentum x {m['maturity']} maturity\n"
                f"x {m['breadth']} breadth = {money(r['implied_value_usd'])}")
        d.multiline_text((x, yy + 28), work, font=font(13), fill=BLU, spacing=5)
        yy += 112
        d.text((x, yy), "HOW TO FARM IT", font=font(13, True), fill=ACC); yy += 26
        for i, step in enumerate(r["farm_steps"][:4], 1):
            for line in textwrap.wrap(f"{i}. {step}", 44)[:3]:
                d.text((x, yy), line, font=font(12), fill=(213, 224, 236)); yy += 17
            yy += 8
    img.save(path, optimize=True)
    print(path)

veda = next(r for r in rows if r["slug"] == "veda")
board_img("screenshots/1-board.png", rows, "The board — ranked by implied launch value",
          "Which pre-token protocol is worth farming next — priced from the snapshot's own traded protocols.")
board_img("screenshots/2-detail.png", rows, "Detail view — Veda, with working and farm plan",
          "Every protocol has a detail view: value range, model inputs and concrete farm steps.", detail=veda)
rwa = sorted([r for r in rows if r["category"] == "RWA"], key=lambda r: -r["farm_score"])
board_img("screenshots/3-filtered.png", rwa, f"Filtered view — category RWA, sorted by farm score ({len(rwa)} shown)",
          "Filter by category, chain, watchlist and farm score; sort by value, farm score, TVL or momentum.")
