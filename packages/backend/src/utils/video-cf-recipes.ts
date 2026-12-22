/**
 * ★ 2026-12-08 C182 CT 영상 스튜디오 레시피(설계서 docs/2026-12-08-c182-video-studio-design.md §3-2 ~ §3-4)
 *
 * 예시 한 편 = 레시피 하나. 1208 Harold 귀 확인을 통과한 그 영상을 만든 값을 고정한다.
 *   - frame = AI 에게 주는 입력 계약(컷 시각 · 크기 · 시점 · 말하는 줄 · 사진 있을 때 제품 자리 · 한국어 옷 · 장소 · 콘셉트)
 *   - pins = 실측 통과한 영어 화면 문장 · 장소 문장 · 소리 공간(writeCfPrompt 가 AI 몫 대신 그대로 씀)
 * 원천 = 공유 노트 hanbit-meeting/{kyeolon-1206/v3, thermage-1206, examples-1208/*}/video.txt · 써마지 MACRO → close · MEDIUM-WIDE → waist(크기 표에 없음)
 * 장소 문장의 「다른 수건 · 잔 · 접시 없음」은 예시 상품 이름을 빼고 「다른 상품 없음」으로 바꿈(고객 상품이 무엇이든 맞게).
 */
import type { CfIndustry, CfPov, CfProductSpot, CfShot } from './video-cf';
import { CF_DEFAULT_MODEL, cfPronouns, type CfModel } from './video-cf-models';

export interface CfRecipeCut { t0: number; t1: number; shot: CfShot; pov: CfPov; speaks: number | null; product: CfProductSpot }
export interface CfRecipe {
  id: string;
  industry: CfIndustry;
  /** 예시 카드 글(목업 EX) · kind = 무슨 CF 인가(카드 큰 글씨) · brand · item = 가상 브랜드 · 예시 상품(작은 글씨 · ★1209 실제 브랜드로 보이지 않게) · say = 꼭 할 말 자리 글 */
  labels: { brand: string; kind: string; item: string; product: string; say: string; benefit: string; period: string };
  /** 예시 영상(public/hub/video) · lines = 그 영상이 말하는 줄(화면 표기 · 한 사람 = 세 줄 · ★ C197 여러 명 4명 = 네 줄) */
  sample: { file: string; sha256: string; lines: string[] };
  /** 입는 상품 = 사진 없이 만들 수 없음 */
  needsPhoto: boolean;
  /** ★ C197 여러 명 예시(출연 brief 만 · min = 최소 사람 수) · 없음 = 한 사람 예시(출연 brief 거절) */
  cast?: { min: number };
  /** outfit = 여자(woman) 옷 · outfitBy = 그 밖 사람 갈래 옷(★ C195 §3-4 · 같은 색 · 결 · 귀걸이 없음 · 읽기 = cfRecipeOutfit) */
  frame: { cuts: CfRecipeCut[]; outfit: string; outfitBy: { man: string; girl: string; boy: string }; place: string; concept: string };
  /** static 의 「{obj}」 = 모델 대명사 자리(★ C195 · 읽기 = cfRecipePins) */
  pins: { style: string; static: string; ambience: string };
}

const BRIGHT = '밝은 실내의 은은한 공간음';
const cut = (t0: number, t1: number, shot: CfShot, pov: CfPov, speaks: number | null, product: CfProductSpot): CfRecipeCut => ({ t0, t1, shot, pov, speaks, product });

export const CF_RECIPES: readonly CfRecipe[] = [
  {
    id: 'beauty-kyeolon', industry: 'beauty',
    labels: { brand: '결온', kind: '신상 세럼 소개', item: '겨울 보습', product: '결온 세럼', say: '건조한 겨울에 쓰는 보습 세럼', benefit: '', period: '' },
    sample: {
      file: 'beauty-kyeolon.mp4', sha256: 'bf8e554f18b1775c2c5d903e319e7a3d6b679761417fbb3245578d1cfa7ef9f5',
      lines: ['찬 바람 부는 요즘, 결온 세럼이에요.', '금빛 뚜껑을 열어 한 방울 덜고, 볼에 톡톡 두드려 주세요.', '깊어지는 계절의 보습, 결온 세럼과 함께해요.'],
    },
    needsPhoto: false,
    frame: {
      cuts: [cut(0, 3.4, 'chest', 'selfie', 1, 'left'), cut(3.4, 8.4, 'waist', 'static', 2, 'counter'), cut(8.4, 12.6, 'close', 'selfie', 3, 'none'), cut(12.6, 15, 'waist', 'static', null, 'counter')],
      outfit: '크림색 얇은 니트 크루넥 스웨터 · 작은 금 귀걸이',
      outfitBy: { man: '크림색 얇은 니트 크루넥 스웨터 · 베이지 면바지', girl: '크림색 얇은 니트 크루넥 스웨터 · 연한 청바지', boy: '크림색 니트 크루넥 스웨터 · 연한 청바지' },
      place: '아침 햇살이 드는 밝은 욕실 · 흰 세면대 · 원목 선반 · 초록 화분',
      concept: '밝은 욕실에서 제품을 덜어 볼에 두드리는 장면',
    },
    pins: {
      style: 'bright, fresh and lively phone-camera look for a Korean skincare brand: high-key natural morning daylight from a frosted window on the left, crisp clean whites, light oak and fresh green, deep focus with the background sharp, natural dewy skin texture with no smoothing, vertical social format.',
      static: 'a bright, airy modern bathroom in fresh morning light: glossy white wall tiles with no lettering, a white stone basin with a brushed brass faucet, a light oak floating shelf with a folded white towel and a small fresh-green potted plant, a tall green plant in the corner, a frosted window on the left letting in bright soft daylight. The mirror stays out of frame; no other bottles, jars, tubes or boxes anywhere; one soft bright daylight source from the window on the left, consistent white balance, nothing reflective facing the camera.',
      ambience: '밝은 욕실의 은은한 공간음',
    },
  },
  {
    id: 'clinic-thermage', industry: 'clinic',
    labels: { brand: '한줄피부의원', kind: '시술 얼리버드 예약', item: '써마지 FLX', product: '써마지 FLX', say: '피부 속 깊이 고주파를 전하는 리프팅', benefit: '20% 할인', period: '12월 예약' },
    sample: {
      file: 'clinic-thermage.mp4', sha256: 'abf01f4395b0f788814fe1be183157f217de1eb2facdecaaa404f7d120a0b3a7',
      lines: ['한줄피부의원, 써마지 FLX예요.', '피부 속 깊이 고주파를 전하는 리프팅이에요.', '12월 연말 얼리버드 예약, 20% 할인해 드려요.'],
    },
    needsPhoto: false,
    frame: {
      cuts: [cut(0, 3.4, 'chest', 'selfie', 1, 'none'), cut(3.4, 7, 'waist', 'static', 2, 'none'), cut(7, 8.2, 'close', 'static', null, 'none'), cut(8.2, 12.8, 'close', 'selfie', 3, 'none'), cut(12.8, 15, 'waist', 'static', null, 'none')],
      outfit: '세이지 그린 니트 가디건 · 아이보리 라운드 티 · 베이지 바지 · 금 귀걸이',
      // 피부과 = 미성년 모델 거절(readCfBrief) · girl · boy 칸은 비우지 않으려 같은 옷(쓰이지 않음)
      outfitBy: { man: '세이지 그린 니트 가디건 · 아이보리 라운드 티 · 베이지 바지', girl: '세이지 그린 니트 가디건 · 아이보리 라운드 티 · 베이지 바지', boy: '세이지 그린 니트 가디건 · 아이보리 라운드 티 · 베이지 바지' },
      place: '창가 자연광이 드는 밝은 피부과 라운지 · 원목 접수대 · 흰 벽 · 초록 화분',
      concept: '밝은 피부과 라운지에서 진행자가 시술을 소개하는 장면',
    },
    pins: {
      style: 'bright, fresh and lively phone-camera look for a Korean skin clinic notice: high-key natural morning daylight from a wide window on the left, crisp clean whites, light oak and fresh green, deep focus with the background sharp, natural skin texture with no smoothing, vertical social format.',
      static: 'a bright, airy skin clinic lounge in fresh morning light: a long reception counter with a light oak front and a smooth white top; plain white walls with no signs, no frames, no screens and no lettering; a wide window on the left with sheer white curtains letting in bright soft daylight; two tall fresh-green potted plants; one small clear glass vase of fresh green leafy branches on the counter top; a few soft white lounge chairs; a pale light oak floor. No computer, no monitor, no tablet, no papers, no brochures, no price list, no medical equipment, no treatment device, no treatment chair or bed; one soft bright daylight source from the window on the left, consistent white balance, nothing reflective facing the camera.',
      ambience: BRIGHT,
    },
  },
  {
    id: 'fashion-soyo', industry: 'fashion',
    labels: { brand: '소요웨어', kind: '신상 니트 할인', item: '울 케이블 니트', product: '울 케이블 니트', say: '굵게 꼬인 짜임이라 한 벌로도 따뜻한 니트', benefit: '10% 할인', period: '이번 주까지' },
    sample: {
      file: 'fashion-soyo.mp4', sha256: '3ac1ad0432c6b8a76fe0f5ae3513c1821fab96bd178cfa68e52de0908e67bd74',
      lines: ['첫 추위엔 울 니트, 소요웨어 신상이에요.', '굵게 꼬인 짜임이라 한 벌로도 따뜻해요.', '이번 주까지 신상 10% 할인해요.'],
    },
    needsPhoto: true,
    frame: {
      // 입음 = 영상 전체의 성질(§3-4) · 다섯 컷 모두 worn
      cuts: [cut(0, 3.6, 'chest', 'selfie', 1, 'worn'), cut(3.6, 8, 'waist', 'static', 2, 'worn'), cut(8, 9.6, 'close', 'static', null, 'worn'), cut(9.6, 12.8, 'chest', 'selfie', 3, 'worn'), cut(12.8, 15, 'waist', 'static', null, 'worn')],
      outfit: '상품 사진의 옷 · 크림색 일자 바지 · 작은 금 귀걸이',
      outfitBy: { man: '상품 사진의 옷 · 베이지 일자 면바지', girl: '상품 사진의 옷 · 크림색 일자 바지', boy: '상품 사진의 옷 · 베이지 면바지' },
      place: '창가 자연광이 드는 밝은 드레스룸 · 원목 옷걸이 · 크림색 러그 · 초록 화분',
      concept: '밝은 드레스룸에서 옷을 입고 짜임을 보여 주는 장면',
    },
    pins: {
      style: 'bright, fresh and lively phone-camera look for a Korean knitwear brand: high-key natural morning daylight from a wide window on the left, crisp clean whites, light oak and fresh green, deep focus with the background sharp, natural skin texture with no smoothing, vertical social format.',
      static: 'a bright, airy dressing room in fresh morning light: plain white walls with no lettering, a light oak clothing rail with a few plain neutral garments on wooden hangers, a pale light oak floor, a soft cream rug, two tall fresh-green potted plants, a wide window on the left with sheer white curtains letting in bright soft daylight. The mirror stays out of frame; no shopping bags, no boxes, no tags, no screens; one soft bright daylight source from the window on the left, consistent white balance, nothing reflective facing the camera.',
      ambience: BRIGHT,
    },
  },
  {
    id: 'food-ohudam', industry: 'food',
    labels: { brand: '오후담', kind: '카페 평일 할인', item: '메이플 크림', product: '메이플 크림', say: '우유 거품 위에 메이플 시럽을 두른 시즌 메뉴', benefit: '20% 할인', period: '이번 주 평일 오후' },
    sample: {
      file: 'food-ohudam.mp4', sha256: '1197b35e1c624198aa625a8b43e51ab88330dfd497fe679c7af3a507ee5b2452',
      lines: ['오후담 시즌 메뉴, 메이플 크림이에요.', '폭신한 우유 거품 위에 메이플 시럽을 둘렀어요.', '이번 주 평일 오후, 20% 할인해 드려요.'],
    },
    needsPhoto: false,
    frame: {
      cuts: [cut(0, 3.4, 'chest', 'selfie', 1, 'left'), cut(3.4, 8.2, 'waist', 'static', 2, 'counter'), cut(8.2, 9.8, 'close', 'static', null, 'counter'), cut(9.8, 12.8, 'chest', 'selfie', 3, 'none'), cut(12.8, 15, 'waist', 'static', null, 'counter')],
      outfit: '크림색 니트 가디건 · 흰 라운드 티 · 베이지 바지 · 작은 금 귀걸이',
      outfitBy: { man: '크림색 니트 가디건 · 흰 라운드 티 · 베이지 바지', girl: '크림색 니트 가디건 · 흰 라운드 티 · 연한 청바지', boy: '크림색 니트 가디건 · 흰 라운드 티 · 연한 청바지' },
      place: '오후 햇살이 드는 조용한 동네 카페 · 흰 원형 테이블 · 원목 의자 · 초록 화분',
      concept: '창가 카페에서 시즌 메뉴 하나를 보여 주는 장면',
    },
    pins: {
      style: 'bright, warm and lively phone-camera look for a Korean neighbourhood cafe: high-key natural afternoon daylight from a wide window on the left, crisp clean whites, light oak and fresh green, deep focus with the background sharp, natural skin texture with no smoothing, vertical social format.',
      static: 'a bright, airy neighbourhood cafe in warm afternoon light: plain warm-white walls with no signs, no menus, no frames and no lettering; a white round table with light oak chairs; a wide window on the left with sheer white curtains letting in bright soft daylight; two tall fresh-green potted plants; a pale light oak floor. The cafe is quiet and empty around {obj}; no other products, no menus, no screens; one soft bright daylight source from the window on the left, consistent white balance, nothing reflective facing the camera.',
      ambience: BRIGHT,
    },
  },
  {
    id: 'commerce-haru', industry: 'commerce',
    labels: { brand: '하루곁', kind: '생활용품 무료 배송', item: '호텔 수건 4장', product: '호텔 수건 4장 세트', say: '보송한 하얀 수건 네 장 한 세트', benefit: '무료 배송', period: '이번 주' },
    sample: {
      file: 'commerce-haru.mp4', sha256: '3ebc3f4333c6e2a94c4bf9a81d539a263fd0e5069e625afc4178c12b0d582954',
      lines: ['하루곁 호텔 수건, 오늘 도착했어요.', '보송한 하얀 수건 네 장이 한 세트예요.', '이번 주 주문하시면 무료 배송해 드려요.'],
    },
    needsPhoto: false,
    frame: {
      cuts: [cut(0, 3.4, 'chest', 'selfie', 1, 'left'), cut(3.4, 8.2, 'waist', 'static', 2, 'counter'), cut(8.2, 9.8, 'close', 'static', null, 'counter'), cut(9.8, 12.8, 'chest', 'selfie', 3, 'none'), cut(12.8, 15, 'waist', 'static', null, 'counter')],
      outfit: '차콜 니트 크루넥 스웨터 · 베이지 일자 바지 · 작은 금 귀걸이',
      outfitBy: { man: '차콜 니트 크루넥 스웨터 · 베이지 일자 바지', girl: '차콜 니트 크루넥 스웨터 · 연한 청바지', boy: '차콜 니트 크루넥 스웨터 · 연한 청바지' },
      place: '아침 햇살이 드는 욕실 옆 복도 · 허리 높이 원목 선반 · 초록 화분',
      concept: '밝은 복도 선반 앞에서 상품 하나를 보여 주는 장면',
    },
    pins: {
      style: 'bright, fresh and lively phone-camera look for a Korean home-goods online shop: high-key natural morning daylight from a wide window on the left, crisp clean whites, light oak and fresh green, deep focus with the background sharp, natural skin texture with no smoothing, vertical social format.',
      static: 'a bright, airy hallway beside a white bathroom in fresh morning light: plain white walls with no lettering, a waist-high light oak open shelf, a small fresh-green potted plant on the shelf, a tall green plant in the corner, a wide window on the left with sheer white curtains letting in bright soft daylight, a pale light oak floor. The mirror stays out of frame; no baskets, no boxes, no screens and no other products anywhere; one soft bright daylight source from the window on the left, consistent white balance, nothing reflective facing the camera.',
      ambience: BRIGHT,
    },
  },
];

export const recipeOf = (id: unknown): CfRecipe | null => CF_RECIPES.find((r) => r.id === id) ?? null;

/** 그 모델의 레시피 옷(★ C195 §3-4 · 여자 = frame.outfit 그대로 · 그 밖 = outfitBy[noun] · planCf 재료 · 조립이 같이 부름) */
export const cfRecipeOutfit = (recipe: CfRecipe, m: Pick<CfModel, 'noun'> = CF_DEFAULT_MODEL): string => (m.noun === 'woman' ? recipe.frame.outfit : recipe.frame.outfitBy[m.noun]);

/** 그 모델 대명사로 채운 pins(★ C195 · static 의 {obj} · 기본 = 지금 글자 그대로 · writeCfPrompt 가 pins 대신 씀 · ★ C197 obj = 출연이면 them) */
export function cfRecipePins(recipe: CfRecipe, m: Pick<CfModel, 'noun'> = CF_DEFAULT_MODEL, obj = cfPronouns(m).obj): CfRecipe['pins'] {
  return { ...recipe.pins, static: recipe.pins.static.replace(/\{obj\}/g, obj) };
}
