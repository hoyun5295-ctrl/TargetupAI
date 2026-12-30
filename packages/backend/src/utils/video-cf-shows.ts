/**
 * video-cf-shows.ts — ★ 1230 C224 영상 스튜디오의 「보기만 하는 예시」 표(설계서 docs/2026-12-30-c224-example-video-renewal-design.md §3).
 *   만드는 틀(= CF_RECIPES)이 아니다 = 의뢰의 recipeId 에 들어갈 수 없음 · 화면은 /api/video-cf/quote 의 shows 로만 읽음.
 *   product = 상품만 나오는 CF 여섯(만들기 판 왼쪽 · 입구 카드) · cast = 여럿이 나오는 CF 하나(예시 창 → 세 모델이 골라진 채 만들기 판).
 *   파일 = frontend/public/hub/video(내용이 바뀌면 새 이름 · 지문은 시험이 봄) · 브랜드는 모두 가상(한줄뷰티 · 한줄웨어 · 한줄카페).
 */
import type { CfIndustry } from './video-cf';
import type { CfCallKey } from './video-cf-cast';

export interface CfShow {
  id: string;
  kind: 'product' | 'cast';
  industry: CfIndustry;
  labels: { brand: string; kind: string; item: string };
  file: string;
  sha256: string;
  /** 멈춘 그림(작은 그림 · 재생 전 · 움직임 줄이기) */
  poster: string;
  lines: Array<{ at: number; text: string }>;
  /** cast 만 = 서는 순서(왼쪽부터) · call = 부르는 말(그 예시를 만든 말 그대로) */
  people?: Array<{ model: string; call: CfCallKey }>;
}

const film = (name: string, industry: CfIndustry, brand: string, kind: string, item: string, sha256: string, lines: [string, string, string, string]): CfShow => ({
  id: `cf-${name}`, kind: 'product', industry, labels: { brand, kind, item }, file: `hj-cf-${name}.mp4`, sha256, poster: `hj-cf-${name}.webp`,
  lines: lines.map((text, i) => ({ at: [0, 4, 7.4, 11][i], text })),
});

export const CF_SHOWS: readonly CfShow[] = [
  film('serum', 'beauty', '한줄뷰티', '세럼 CF', '앰버 세럼', '9bbdb933657a0b5cce5bc2b3e0c7b713ebea327ea1383ed2eb2448b82d923b47', ['아침의 첫 줄은,', '한 방울이면 충분합니다.', '맑게 스미고, 은은하게 빛나는,', '한줄뷰티 앰버 세럼.']),
  film('knit', 'fashion', '한줄웨어', '니트 CF', '케이블 니트', 'fd2b060defc130d0ba90c06f7b12d65a731e1fe73ab3973a88bf517aa70d866b', ['실 한 줄이,', '한 코 한 코, 겨울을 엮습니다.', '도톰하게 감싸는, 선명한 파랑.', '한줄웨어 케이블 니트.']),
  film('latte', 'food', '한줄카페', '음료 CF', '딸기 라떼', '5fee11039a47395d35d3eb67f21b909fbef6ae0aa325e131cec2c98db8a566ec', ['딸기 한 줄이,', '차가운 우유를 분홍으로 물들입니다.', '한 모금이면, 오후가 달라지는 맛.', '한줄카페 딸기 라떼.']),
  film('gifts', 'commerce', '한줄뷰티', '선물 세트 CF', '새해 선물 세트', 'baed63e75bb0a980e69ab1a55401bac108cb06f59aee8d672ba450191f081f2f', ['리본 한 줄로,', '마음을 단정하게 묶었습니다.', '하나씩 쌓이는, 새해 인사.', '한줄뷰티 새해 선물 세트.']),
  film('sneaker', 'fashion', '한줄웨어', '신발 CF', '레더 스니커즈', 'a8db2f4959e0f582365c2189a3b824039c51ba65aece21571670efc3fc57effe', ['끈 한 줄.', '단단히 묶으면, 준비는 끝났습니다.', '가볍게 딛고, 오래 걷는 하루.', '한줄웨어 레더 스니커즈.']),
  film('cream', 'beauty', '한줄뷰티', '크림 CF', '젤 크림', '68c1aa4a80d97f8b97396035dae6a82697d79e38dd56ae3089585c1103de3225', ['부드럽게, 한 줄.', '뚜껑을 여는 순간, 촉촉함이 시작됩니다.', '얇게 펴 바르고, 가볍게 마무리.', '한줄뷰티 젤 크림.']),
  {
    id: 'cast-wear-trio', kind: 'cast', industry: 'fashion', labels: { brand: '한줄웨어', kind: '세 명이 함께 나오는 CF', item: '케이블 니트 세 가지 색' },
    file: 'hj-wear-trio.mp4', sha256: 'f29f5026d8e7bf78293f6c178dd6df1edd31959f18afa6796a31bba4d25272cf', poster: 'hj-wear-trio.webp',
    lines: [{ at: 0, text: '저는 파랑이요. 오늘 기분이 맑거든요.' }, { at: 3.8, text: '저는 노랑. 햇살 같아서 좋아요.' }, { at: 7.6, text: '저는 빨강. 같은 니트, 다른 기분이에요.' }],
    people: [{ model: 'ms-hanjul', call: 'woman' }, { model: 'doyun', call: 'man' }, { model: 'jian', call: 'female_friend' }],
  },
];
