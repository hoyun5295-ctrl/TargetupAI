# pdf.js 가 부른다 · 크롬 PDF 쪽 크기(정수 pt 로 반올림 = 709×510pt = 250.12×179.92mm)를 정확히 250×180mm 로 맞추고 검사한다
# 내용은 쪽 왼쪽 위에서부터 250mm × 180mm 로 그려져 있으므로 상자 = 왼쪽 위 기준 [0, 위끝 - 180mm, 250mm, 위끝]
# 검사 = 쪽 크기 250.00 × 180.00mm · 글꼴 0(글자가 전부 아웃라인)
# python tools/pdfbox.py <PDF> [가로mm 세로mm · 기본 250 180]
import os, sys
from pypdf import PdfReader, PdfWriter
from pypdf.generic import RectangleObject

MM = 72 / 25.4
WMM, HMM = (int(sys.argv[2]), int(sys.argv[3])) if len(sys.argv) > 3 else (250, 180)
W, H = WMM * MM, HMM * MM


def font_count(res, seen):
    if not res:
        return 0
    res = res.get_object()
    n = len(res['/Font'].get_object()) if '/Font' in res else 0
    for v in (res.get('/XObject') or {}).values():
        o = v.get_object()
        if id(o) not in seen and o.get('/Subtype') == '/Form':
            seen.add(id(o))
            n += font_count(o.get('/Resources'), seen)
    return n


if __name__ == '__main__':
    src = sys.argv[1]
    w = PdfWriter(clone_from=PdfReader(src))
    for p in w.pages:
        top = float(p.mediabox.top)
        box = RectangleObject([0, top - H, W, top])
        p.mediabox = box
        p.cropbox = box
        p.trimbox = box
        p.bleedbox = box
    tmp = src + '.tmp'
    with open(tmp, 'wb') as f:
        w.write(f)
    os.replace(tmp, src)

    r = PdfReader(src)
    sizes = {(round(float(p.mediabox.width) / MM, 2), round(float(p.mediabox.height) / MM, 2)) for p in r.pages}
    fonts = sum(font_count(p.get('/Resources'), set()) for p in r.pages)
    print(f'쪽 {len(r.pages)} · 크기 {sizes} mm · 글꼴 {fonts} · {os.path.getsize(src) / 1024 / 1024:.2f}MB')
    if sizes != {(float(WMM), float(HMM))} or fonts:
        sys.exit('검사 실패')
