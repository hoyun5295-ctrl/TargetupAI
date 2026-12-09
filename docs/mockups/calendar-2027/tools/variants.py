# 인쇄소에 넘길 네 판 = {RGB, CMYK} × {도련 없음, 도련 2mm} (1201 Harold 「도련 2mm · RGB/CMYK 둘 다 · 골라 쓰시게」)
# 입력 = pdf.js 가 만든 RGB · 도련 없음 판(글꼴 0 · 250×180mm) · 같은 폴더에 나머지 셋을 쓰고 넷 모두 검사한다.
# 도련 = 재단 상자(TrimBox) 250×180 그대로 · 쪽(MediaBox) 만 사방 2mm 넓힘(254×184) · 바탕이 흰색이고 가장자리에 닿는 요소가 없어 넓힌 자리는 흰 종이
# CMYK = Japan Color 2001 Coated(Windows 내장 프로파일) · 상대 색도 + 검정점 보정
#   · 회색(채널 차 12 이하) = 먹(K) 한 색 · 밝기(L*)가 같은 K 값 · K 로 못 내는 어두운 색(#111 · #000) = K100 · 흰색 = 0
#   · 그 밖의 색(주황) = 프로파일 변환 · 장면 · 로고 그림 = 같은 규칙을 점마다(장면 = CMYK JPEG · 로고 = 무손실 + 투명 마스크 그대로)
#   · 검사 = 쪽 · 재단 크기 · 글꼴 0 · RGB 0 + 색 교정(CMYK 를 같은 프로파일로 되돌려 원본과 ΔE · 잉크 총량)
# python tools/variants.py <...-RGB-도련없음.pdf>
import io, os, re, sys, zlib
import numpy as np
from PIL import Image, ImageCms
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ArrayObject, NameObject, NumberObject, RectangleObject

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pdfbox import MM, font_count

BLEED = 2 * MM
TAIL = 'RGB-도련없음.pdf'
PROFILE = os.path.join(os.environ['WINDIR'], 'System32/spool/drivers/color/JapanColor2001Coated.icc')
REL, BPC = ImageCms.Intent.RELATIVE_COLORIMETRIC, ImageCms.Flags.BLACKPOINTCOMPENSATION
CMYK = ImageCms.getOpenProfile(PROFILE)
SRGB, LAB = ImageCms.createProfile('sRGB'), ImageCms.createProfile('LAB')
RGB2CMYK = ImageCms.buildTransform(SRGB, CMYK, 'RGB', 'CMYK', REL, BPC)
RGB2LAB = ImageCms.buildTransform(SRGB, LAB, 'RGB', 'LAB', REL)
K_ROW = Image.new('CMYK', (256, 1))
K_ROW.putdata([(0, 0, 0, k) for k in range(256)])
CMYK2LAB = ImageCms.buildTransform(CMYK, LAB, 'CMYK', 'LAB', REL)
K_L = np.asarray(ImageCms.applyTransform(K_ROW, CMYK2LAB))[0, :, 0]
# 밝기(L*, 0~255 눈금) → 같은 밝기의 K · K 로 못 내는 어두운 값 = K100
KLUT = np.array([next((k for k in range(256) if K_L[k] <= l), 255) for l in range(256)], dtype=np.uint8)

NUM = rb'(-?(?:\d+\.?\d*|\.\d+))'
COLOR = re.compile(rb'(?<![\w.\-])' + NUM + rb'\s+' + NUM + rb'\s+' + NUM + rb'\s+(rg|RG)(?!\w)')
mapped = {}


def to_cmyk(rgb):
    px = tuple(round(float(v) * 255) for v in rgb)
    if px not in mapped:
        if max(px) - min(px) <= 12:
            t = RGB2LAB.apply(Image.new('RGB', (1, 1), px)).getpixel((0, 0))[0]
            mapped[px] = (0, 0, 0, KLUT[t] / 255)
        else:
            mapped[px] = tuple(v / 255 for v in RGB2CMYK.apply(Image.new('RGB', (1, 1), px)).getpixel((0, 0)))
    return mapped[px]


def contents(page):
    c = page['/Contents'].get_object()
    return [x.get_object() for x in c] if isinstance(c, list) else [c]


def page_images(pages):
    seen = {}
    for p in pages:
        for ref in (p['/Resources'].get('/XObject') or {}).values():
            seen[ref.idnum] = ref.get_object()
    return seen.values()


def image_to_cmyk(im, src):
    # 그림도 글자와 같은 규칙 = 무채색(채널 차 12 이하) 먹 한 색 · 24 이상 프로파일 변환 · 사이는 섞어 경계 얼룩을 막는다
    # (장면 속 검정 · 회색 UI 글자가 4색 · 잉크 340% 대로 찍혀 번지는 것을 막음)
    to_c = ImageCms.buildTransform(src, CMYK, 'RGB', 'CMYK', REL, BPC)
    to_l = ImageCms.buildTransform(src, LAB, 'RGB', 'LAB', REL)
    out = Image.new('CMYK', im.size)
    for y in range(0, im.height, 256):
        band = im.crop((0, y, im.width, min(y + 256, im.height)))
        rgb = np.asarray(band, dtype=np.int32)
        icc = np.asarray(ImageCms.applyTransform(band, to_c), dtype=np.int32)
        gray = np.zeros_like(icc)
        gray[..., 3] = KLUT[np.asarray(ImageCms.applyTransform(band, to_l))[..., 0]]
        w = np.clip(rgb.max(-1) - rgb.min(-1) - 12, 0, 12)[..., None]
        mix = ((gray * (12 - w) + icc * w + 6) // 12).astype(np.uint8)
        out.paste(Image.frombytes('CMYK', band.size, mix.tobytes()), (0, y))
    return out


def to_cmyk_pdf(w):
    for p in w.pages:
        for c in contents(p):
            def sub(m):
                op = b'k' if m.group(4) == b'rg' else b'K'
                return ' '.join(f'{round(v, 4):g}' for v in to_cmyk(m.group(1, 2, 3))).encode() + b' ' + op
            c.set_data(COLOR.sub(sub, c.get_data()))
    for o in page_images(w.pages):
        cs = o['/ColorSpace']
        icc = cs[1].get_object()
        if cs[0] != '/ICCBased' or icc['/N'] != 3 or o['/BitsPerComponent'] != 8:
            sys.exit(f'모르는 그림 색 공간: {cs}')
        src = ImageCms.ImageCmsProfile(io.BytesIO(icc.get_data()))
        if o['/Filter'] == '/DCTDecode':
            out = io.BytesIO()
            image_to_cmyk(Image.open(io.BytesIO(o._data)).convert('RGB'), src).save(out, 'JPEG', quality=95)
            o._data = out.getvalue()
            # Pillow 는 CMYK JPEG 를 Adobe 관례(뒤집힌 값)로 쓴다 → PDF 는 Decode 로 되돌린다(img2pdf 와 같은 방식)
            o[NameObject('/Decode')] = ArrayObject([NumberObject(1), NumberObject(0)] * 4)
        elif o['/Filter'] == '/FlateDecode':
            im = Image.frombytes('RGB', (o['/Width'], o['/Height']), o.get_data())
            o._data = zlib.compress(image_to_cmyk(im, src).tobytes(), 9)
            o.pop('/DecodeParms', None)
        else:
            sys.exit(f'모르는 그림 압축: {o["/Filter"]}')
        o.decoded_self = None
        o[NameObject('/ColorSpace')] = NameObject('/DeviceCMYK')
    w.compress_identical_objects()  # 쓰이지 않게 된 RGB 프로파일 제거


def add_bleed(w):
    for p in w.pages:
        t = [float(v) for v in p.trimbox]
        box = RectangleObject([t[0] - BLEED, t[1] - BLEED, t[2] + BLEED, t[3] + BLEED])
        p.mediabox = box
        p.cropbox = box
        p.bleedbox = box
        p.trimbox = RectangleObject(t)


def mm(box):
    return round(float(box.width) / MM, 2), round(float(box.height) / MM, 2)


def check(path, media, cmyk):
    r = PdfReader(path)
    raw = open(path, 'rb').read()
    medias = {mm(p.mediabox) for p in r.pages}
    trims = {mm(p.trimbox) for p in r.pages}
    fonts = sum(font_count(p.get('/Resources'), set()) for p in r.pages)
    rgb_ops = sum(len(COLOR.findall(c.get_data())) for p in r.pages for c in contents(p))
    spaces = {str(o['/ColorSpace'][0] if isinstance(o['/ColorSpace'], list) else o['/ColorSpace']) for o in page_images(r.pages)}
    rgb_left = rgb_ops + raw.count(b'/ICCBased') + raw.count(b'/DeviceRGB')
    print(f'{os.path.basename(path)} · 쪽 {len(r.pages)} · 쪽 크기 {medias} · 재단 {trims} · 글꼴 {fonts} · RGB 색 지정 {rgb_ops} · 그림 색 공간 {spaces} · {len(raw) / 1024 / 1024:.2f}MB')
    if medias != {media} or trims != {(250.0, 180.0)} or fonts or (cmyk and (rgb_left or spaces != {'/DeviceCMYK'})):
        sys.exit('검사 실패')


def decode(o, mode):
    if o['/Filter'] == '/DCTDecode':
        return Image.open(io.BytesIO(o._data)).convert(mode)  # Pillow 가 Adobe 뒤집힘을 되돌려 읽는다(= PDF Decode 와 같은 값)
    return Image.frombytes(mode, (o['/Width'], o['/Height']), o.get_data())


def proof(base, path):
    # 색 교정 = 우리 CMYK 와 「프로파일 변환만 한 CMYK」를 같은 프로파일로 되돌려 비교(ΔE) · 잉크 총량 최대(%)
    ra, rb = PdfReader(base), PdfReader(path)
    done = set()
    for pa, pb in zip(ra.pages, rb.pages):
        xa, xb = pa['/Resources']['/XObject'], pb['/Resources']['/XObject']
        for name in xa:
            ref = xa.raw_get(name).idnum
            if ref in done:
                continue
            done.add(ref)
            oa, ob = xa[name].get_object(), xb[name].get_object()
            src = ImageCms.ImageCmsProfile(io.BytesIO(oa['/ColorSpace'][1].get_object().get_data()))
            rgb, ours = decode(oa, 'RGB').reduce(2), decode(ob, 'CMYK').reduce(2)
            plain = ImageCms.applyTransform(rgb, ImageCms.buildTransform(src, CMYK, 'RGB', 'CMYK', REL, BPC))
            # Pillow LAB = L 0~255 눈금 · a b 는 부호 있는 8비트를 그대로 담음 → 되돌려 계산
            la, lb = (np.asarray(ImageCms.applyTransform(x, CMYK2LAB)).astype(np.int16) for x in (plain, ours))
            la[..., 1:], lb[..., 1:] = (np.where(x[..., 1:] > 127, x[..., 1:] - 256, x[..., 1:]) for x in (la, lb))
            d = (la - lb).astype(np.float32)
            d[..., 0] /= 2.55
            de = np.sqrt((d ** 2).sum(-1))
            tac = lambda x: np.asarray(x, dtype=np.float32).sum(-1).max() / 2.55
            print(f'  {name} {ob["/Width"]}×{ob["/Height"]} · ΔE 평균 {de.mean():.2f} · 99% {np.percentile(de, 99):.2f} · 잉크 최대 {tac(plain):.0f}% → {tac(ours):.0f}%')


if __name__ == '__main__':
    base = sys.argv[1]
    if not base.endswith(TAIL):
        sys.exit(f'입력 파일 이름은 ...{TAIL} 이어야 한다')
    head = base[: -len(TAIL)]
    for name, cmyk, bleed in (('RGB-도련2mm', False, True), ('CMYK-도련없음', True, False), ('CMYK-도련2mm', True, True)):
        w = PdfWriter(clone_from=PdfReader(base))
        if cmyk:
            to_cmyk_pdf(w)
        if bleed:
            add_bleed(w)
        with open(head + name + '.pdf', 'wb') as f:
            w.write(f)
    print('색 바꿈(RGB 0~255 → CMYK %):', {k: tuple(round(v * 100) for v in c) for k, c in mapped.items()})
    for name, cmyk, bleed in (('RGB-도련없음', False, False), ('RGB-도련2mm', False, True), ('CMYK-도련없음', True, False), ('CMYK-도련2mm', True, True)):
        check(head + name + '.pdf', (254.0, 184.0) if bleed else (250.0, 180.0), cmyk)
    print('색 교정(그림 · 프로파일 변환만 한 것 대비):')
    proof(base, head + 'CMYK-도련없음.pdf')
