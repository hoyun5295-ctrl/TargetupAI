# 멈춘 병의 라벨 자리에 실제 상품 사진의 라벨을 얹을 그림(영상 크기의 투명 PNG)을 만든다 — 자리 = 가장 잘 맞는 크기와 위치를 찾는다
#   python tools/keep_label.py <그 장면 한 장.jpg> <누끼.png> <낼 라벨.png> <위아래로 견준 그림.jpg>
#   다음 업체 = 라벨 네모(누끼 안 비율 box)와 병의 대략 자리(너비 372 ~ 396 · 왼쪽 166 · 위 588)를 바꾼다 · 견준 그림을 눈으로 확인한 뒤에만 쓴다
import sys, numpy as np
from PIL import Image, ImageFilter
frame, cut, out, chk = sys.argv[1:5]
F = Image.open(frame).convert('RGB'); C = Image.open(cut).convert('RGBA'); C = C.crop(C.getbbox())
W, H = C.size; box = [round(W*.104), round(H*.578), round(W*.892), round(H*.84)]  # 라벨 네모(원본 비율)
fg = np.asarray(F.convert('L'), float)
best = None
for w in np.arange(372, 396, 1.0):
    s = w / W; L = C.crop(box).convert('RGB').resize((round((box[2]-box[0])*s), round((box[3]-box[1])*s)), Image.LANCZOS)
    t = np.asarray(L.convert('L').filter(ImageFilter.GaussianBlur(.8)), float); t -= t.mean(); n = np.sqrt((t*t).sum())
    x0, y0 = round(166 + box[0]*s), round(588 + box[1]*s)
    for y in range(y0-14, y0+15):
        for x in range(x0-10, x0+11):
            p = fg[y:y+t.shape[0], x:x+t.shape[1]]; p = p - p.mean(); r = (p*t).sum() / (np.sqrt((p*p).sum())*n)
            if best is None or r > best[0]: best = (r, x, y, L)
r, x, y, L = best; print('일치', round(r, 3), 'x', x, 'y', y, L.size)
a = np.asarray(F, float)[y:y+L.size[1], x:x+L.size[0]]; b = np.asarray(L, float)
g = np.median(a, (0, 1)) / np.median(b, (0, 1)); print('밝기 비', g.round(3))
L = Image.fromarray(np.clip(b * g, 0, 255).astype('uint8'))
m = Image.new('L', L.size, 0); m.paste(255, (5, 4, L.size[0]-5, L.size[1]-4)); m = m.filter(ImageFilter.GaussianBlur(2))
O = Image.new('RGBA', F.size, (0, 0, 0, 0)); L.putalpha(m); O.paste(L, (x, y)); O.save(out)
G = F.convert('RGBA'); G.alpha_composite(O); z = (x-30, y-30, x+L.size[0]+30, y+L.size[1]+30)
A, B = F.crop(z), G.convert('RGB').crop(z); S = Image.new('RGB', (A.size[0]*3, A.size[1]*6+10)); S.paste(A.resize((A.size[0]*3, A.size[1]*3), 1), (0, 0)); S.paste(B.resize((A.size[0]*3, A.size[1]*3), 1), (0, A.size[1]*3+10)); S.save(chk)
