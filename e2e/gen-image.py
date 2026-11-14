"""產生測試用的「合成食物照片」（木桌上一盤麵）。
注意：這是合成圖，只用來驗證流程；去背品質請用真實食物照片再確認。"""
import math
import os
import random
import sys

from PIL import Image, ImageDraw, ImageFilter

out = sys.argv[1] if len(sys.argv) > 1 else "food.jpg"
seed = int(sys.argv[2]) if len(sys.argv) > 2 else 7
random.seed(seed)
W, H = 900, 700

img = Image.new("RGB", (W, H), (150, 105, 65))
d = ImageDraw.Draw(img)
for y in range(0, H, 70):
    s = random.randint(-14, 14)
    d.rectangle([0, y, W, y + 68], fill=(150 + s, 105 + s, 65 + s))
    d.line([0, y + 68, W, y + 68], fill=(90, 60, 35), width=3)
for _ in range(1600):
    x, y = random.randint(0, W), random.randint(0, H)
    d.line([x, y, x + random.randint(20, 80), y], fill=(130, 90, 55), width=1)

shadow = Image.new("L", (W, H), 0)
ImageDraw.Draw(shadow).ellipse([160, 150, 760, 650], fill=150)
shadow = shadow.filter(ImageFilter.GaussianBlur(18))
img.paste((40, 25, 10), (12, 16), shadow)
d = ImageDraw.Draw(img)

# 盤子
d.ellipse([150, 120, 750, 620], fill=(250, 250, 248))
d.ellipse([185, 155, 715, 585], fill=(238, 238, 235))

# 麵條
cx, cy = 450, 370
for _ in range(900):
    a = random.random() * 6.283
    r = random.random() ** 0.5 * 190
    x, y = cx + r * math.cos(a), cy + r * math.sin(a) * 0.9
    col = (235 + random.randint(-15, 15), 170 + random.randint(-30, 30), 60 + random.randint(-20, 20))
    st = random.randint(0, 360)
    d.arc([x - 30, y - 14, x + 30, y + 14], st, st + 120, fill=col, width=5)

# 肉塊
for x, y in [(380, 330), (500, 310), (450, 420), (540, 400), (360, 420)]:
    d.ellipse([x - 38, y - 30, x + 38, y + 30], fill=(120, 60, 35))
    d.ellipse([x - 30, y - 22, x + 20, y + 10], fill=(150, 80, 45))

# 蔥花與青菜
for _ in range(70):
    a = random.random() * 6.283
    r = random.random() ** 0.5 * 175
    x, y = cx + r * math.cos(a), cy + r * math.sin(a) * 0.9
    d.ellipse([x - 5, y - 5, x + 5, y + 5], fill=(60 + random.randint(0, 30), 150 + random.randint(0, 40), 60))
for x, y in [(330, 360), (570, 350), (450, 280)]:
    d.ellipse([x - 26, y - 22, x + 26, y + 22], fill=(40, 130, 50))
    d.ellipse([x - 18, y - 24, x + 4, y - 4], fill=(70, 170, 70))

img = img.filter(ImageFilter.GaussianBlur(0.8))
os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
img.save(out, quality=90)
print("saved", out, img.size)
