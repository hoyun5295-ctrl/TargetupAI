# raw/ 의 영상 장면(3배)을 내용 크기로 잘라 img/m01 ~ m12.jpg 로 저장하고 index.html 의 SHOT_W(영상 1배 기준 너비)를 고친다
# python tools/crop.py   (calendar-2027 폴더에서)
import json, re
from PIL import Image

TIMES = [34.6, 129.2, 119.8, 133.7, 237.5, 262.6, 228.2, 156.2, 75.7, 197.1, 138.2, 274.8]  # 1월 ~ 12월
S = 3  # shot.js 배율

widths = []
for i, t in enumerate(TIMES):
    im = Image.open(f'raw/f{t:.1f}.png').convert('RGB')
    W, H = im.size
    # 로고 줄(위 110) · 각주(아래 1005 ~) 밖의 내용만 · 옅은 그림자는 230 문턱으로 뺀다
    mask = im.convert('L').point(lambda v: 255 if v < 230 else 0)
    x0, y0, x1, y1 = mask.crop((0, 110 * S, W, 1005 * S)).getbbox()
    y0 += 110 * S
    y1 += 110 * S
    m = 80 * S  # 카드 그림자(흐림 60 · 아래로 24)까지 담는다
    box = (max(0, x0 - m), max(100 * S, y0 - m), min(W, x1 + m), min(1010 * S, y1 + m))
    im.crop(box).save(f'img/m{i + 1:02d}.jpg', quality=90)
    widths.append(round((box[2] - box[0]) / S))

s = open('index.html', encoding='utf-8', newline='').read()
s = re.sub(r'const SHOT_W = \[[^\]]*\];', 'const SHOT_W = ' + json.dumps(widths) + ';', s)
open('index.html', 'w', encoding='utf-8', newline='').write(s)
print(widths)
