/**
 * ★ 2026-12-08 C182 CT 영상 스튜디오 레시피(설계서 docs/2026-12-08-c182-video-studio-design.md §3-2 ~ §3-4)
 *
 * 예시 한 편 = 레시피 하나. 1208 Harold 귀 확인을 통과한 그 영상을 만든 값을 고정한다.
 *   - frame = AI 에게 주는 입력 계약(컷 시각 · 크기 · 시점 · 말하는 줄 · 사진 있을 때 제품 자리 · 한국어 옷 · 장소 · 콘셉트)
 *   - pins = 실측 통과한 영어 화면 문장 · 장소 문장 · 소리 공간(writeCfPrompt 가 AI 몫 대신 그대로 씀)
 * ★ 1230 C224 = 한줄 브랜드 예시 여섯 편으로 바꿈(원천 지시문 = scratch/c220/video/final · 설계서 docs/2026-12-30-c224-example-video-renewal-design.md §2) · id 는 저장된 일이 들고 있어 그대로 · 아래 원천 = 옛 편.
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
  sample: { file: string; sha256: string; lines: string[]; /** ★ C224 그 영상에 나온 모델 · 없음 = 기본 모델(화면 = 「이 예시처럼 만들기」가 고른 채로 엶) */ model?: string };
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
    labels: { brand: '한줄뷰티', kind: '신상 세럼 소개', item: '앰버 세럼', product: '앰버 세럼', say: '건조한 겨울에 쓰는 보습 세럼', benefit: '', period: '' },
    sample: {
      file: 'hj-beauty-jian.mp4', sha256: 'ec4a884132d8eeb3c8a4042bd28a0be5fd934e6861d8bc51913ec9c43b9f62d7', model: 'jian',
      lines: ['요즘 아침엔, 한줄뷰티 세럼이에요.', '세안 뒤에 한 방울, 볼에 톡톡 두드려 주세요.', '깊어지는 계절의 보습, 한줄뷰티와 함께해요.'],
    },
    needsPhoto: false,
    frame: {
      cuts: [cut(0, 3.4, 'chest', 'selfie', 1, 'left'), cut(3.4, 8.4, 'waist', 'static', 2, 'counter'), cut(8.4, 12.6, 'chest', 'static', 3, 'left'), cut(12.6, 15, 'close', 'static', null, 'left')],
      outfit: '하늘색 도톰한 니트 크루넥 스웨터 · 작은 금 귀걸이',
      outfitBy: { man: '하늘색 도톰한 니트 크루넥 스웨터 · 베이지 면바지', girl: '하늘색 도톰한 니트 크루넥 스웨터 · 연한 청바지', boy: '하늘색 도톰한 니트 크루넥 스웨터 · 연한 청바지' },
      place: '아침 햇살이 드는 밝은 욕실 · 복숭아색 벽 · 흰 세면대 · 원목 선반 · 초록 화분',
      concept: '밝은 욕실에서 상품을 들어 보여 주고 볼에 두드리는 장면',
    },
    pins: {
      style: 'a bright, fresh and polished look for a modern Korean beauty brand: high-key natural morning daylight from a frosted window on the left, crisp clean whites with soft peach and coral accents, deep focus with the background sharp, natural dewy skin texture with no smoothing, vertical social format.',
      static: 'a bright, airy modern bathroom in fresh morning light: smooth pale peach walls with no lettering, a white stone basin with a brushed brass faucet, a light oak floating shelf with one folded coral towel and a small fresh-green potted plant, a frosted window on the left letting in bright soft daylight. The mirror stays out of frame; no other bottles, jars, tubes or boxes anywhere; one soft bright daylight source from the window on the left, consistent white balance, nothing reflective facing the camera.',
      ambience: '밝은 욕실의 은은한 공간음',
    },
  },
  {
    id: 'clinic-thermage', industry: 'clinic',
    labels: { brand: '한줄의원', kind: '피부 상담 예약', item: '피부 상담', product: '피부 상담', say: '먼저 듣고 천천히 설명하는 상담', benefit: '', period: '' },
    sample: {
      file: 'hj-clinic-ms.mp4', sha256: 'f3f210f02003b21e2463aff97d05bba3bfe7a0af7000d15329a63ab60ee72a3e',
      lines: ['피부 상담, 계속 미루셨죠?', '저희 한줄의원은, 먼저 듣고 천천히 설명해 드려요.', '편한 시간만 알려 주세요. 기다릴게요.'],
    },
    needsPhoto: false,
    frame: {
      cuts: [cut(0, 3.4, 'chest', 'static', 1, 'none'), cut(3.4, 8.4, 'waist', 'static', 2, 'none'), cut(8.4, 12.6, 'chest', 'static', 3, 'none'), cut(12.6, 15, 'close', 'static', null, 'none')],
      outfit: '아이보리 테일러드 재킷 · 흰 라운드 티 · 작은 진주 귀걸이',
      outfitBy: { man: '아이보리 테일러드 재킷 · 흰 라운드 티 · 베이지 바지', girl: '아이보리 니트 가디건 · 흰 라운드 티 · 베이지 바지', boy: '아이보리 니트 가디건 · 흰 라운드 티 · 베이지 바지' },
      place: '조용한 피부과 라운지 · 하늘색 둥근 벽 · 큰 창 · 연한 안락의자',
      concept: '조용한 라운지에서 진행자가 두 손을 모으고 다정하게 안내하는 장면',
    },
    pins: {
      style: 'a calm, bright and premium look for a modern Korean skin clinic: high-key soft daylight, pale powder-blue and white tones with one thin warm orange accent, deep focus with the background sharp, natural skin texture with no smoothing, vertical social format.',
      static: 'a quiet, airy reception lounge: a smooth curved powder-blue wall with no lettering and one long thin level line of warm orange light set into it at shoulder height, a white terrazzo floor, a tall window on the right letting in soft daylight, one pale armchair far behind {obj}. No desk, no screens, no papers; consistent white balance.',
      ambience: '조용한 실내의 은은한 공간음',
    },
  },
  {
    id: 'fashion-soyo', industry: 'fashion',
    labels: { brand: '한줄웨어', kind: '신상 니트 소개', item: '케이블 니트', product: '케이블 니트', say: '도톰해서 한 벌로도 따뜻한 니트', benefit: '', period: '' },
    sample: {
      file: 'hj-wear-ms.mp4', sha256: '41da48da1523ec04ac1058af427ec8b85fe8c45c16876c06ad06a41c904d13c9',
      lines: ['올겨울엔, 색 하나면 충분해요.', '한줄웨어 케이블 니트예요. 도톰해서 따뜻해요.', '입는 순간, 기분부터 달라져요.'],
    },
    // 입는 상품 = 사진의 옷 그대로 입음(사진 없이 만들 수 없음)
    needsPhoto: true,
    frame: {
      cuts: [cut(0, 3.4, 'chest', 'static', 1, 'worn'), cut(3.4, 8.4, 'waist', 'static', 2, 'worn'), cut(8.4, 12.6, 'full', 'static', 3, 'worn'), cut(12.6, 15, 'waist', 'static', null, 'worn')],
      outfit: '상품 사진의 옷 · 아이보리 일자 면바지 · 흰 스니커즈 · 작은 금 귀걸이',
      outfitBy: { man: '상품 사진의 옷 · 베이지 일자 면바지 · 흰 스니커즈', girl: '상품 사진의 옷 · 아이보리 일자 면바지 · 흰 스니커즈', boy: '상품 사진의 옷 · 베이지 면바지 · 흰 스니커즈' },
      place: '버터색 벽의 밝은 스튜디오 · 창으로 든 햇살',
      concept: '밝은 노란 벽 앞에서 옷을 입고 결을 보여 주고 가볍게 도는 장면',
    },
    pins: {
      style: 'a bold, colourful and polished look for a modern Korean fashion brand: high-key crisp sunlight, a seamless butter-yellow studio wall, clean saturated colour, deep focus, natural skin texture with no smoothing, vertical social format.',
      static: 'a seamless butter-yellow studio wall and floor with no lettering, one clean slanting shape of window sunlight on the wall, one crisp shadow beside {obj}, no furniture, no props, no plants; one bright sunlight source from the left, consistent white balance.',
      ambience: BRIGHT,
    },
  },
  {
    id: 'food-ohudam', industry: 'food',
    labels: { brand: '한줄카페', kind: '시즌 메뉴 소개', item: '딸기 라떼', product: '딸기 라떼', say: '딸기를 듬뿍 넣은 겨울 시즌 라떼', benefit: '', period: '' },
    sample: {
      file: 'hj-cafe-doyun.mp4', sha256: '61cac6870d40f2a7eb1a584cf7f2a2ba2dea19d73627e2f50ca0619a2376eebe', model: 'doyun',
      lines: ['딸기 철이 돌아왔어요.', '한줄카페 딸기 라떼예요. 이 색 좀 보세요.', '오늘 오후엔, 잠깐 들렀다 가세요.'],
    },
    needsPhoto: false,
    frame: {
      cuts: [cut(0, 3.4, 'chest', 'selfie', 1, 'left'), cut(3.4, 8.4, 'waist', 'static', 2, 'left'), cut(8.4, 12.6, 'chest', 'static', 3, 'counter'), cut(12.6, 15, 'close', 'static', null, 'left')],
      outfit: '크림색 도톰한 케이블 니트 스웨터 · 베이지 면바지 · 작은 금 귀걸이',
      outfitBy: { man: '크림색 도톰한 케이블 니트 스웨터 · 베이지 면바지', girl: '크림색 도톰한 케이블 니트 스웨터 · 연한 청바지', boy: '크림색 도톰한 케이블 니트 스웨터 · 연한 청바지' },
      place: '오후 햇살이 드는 창가 카페 · 크림색 벽 · 원목 창가 테이블 · 민트색 조명',
      concept: '창가 카페에서 메뉴 하나를 햇빛에 비춰 보여 주는 장면',
    },
    pins: {
      style: 'a bright, cosy and polished look for a modern Korean cafe: high-key natural afternoon daylight from a large window on the left, clean cream walls with soft mint accents, deep focus with the background sharp, natural skin texture with no smoothing, vertical social format.',
      static: 'a bright modern cafe corner by a large window: smooth cream walls with no lettering, a light oak window counter, a mint-green pendant lamp, one small white vase with green leaves, clear blue sky outside the window. No menu board, no other cups, plates or products anywhere; one soft bright daylight source from the window on the left, consistent white balance.',
      ambience: '밝은 카페의 은은한 공간음',
    },
  },
  {
    id: 'commerce-haru', industry: 'commerce',
    labels: { brand: '한줄뷰티', kind: '새해 선물 세트', item: '선물 세트', product: '새해 선물 세트', say: '리본까지 묶어 보내 드리는 새해 선물', benefit: '리본 포장', period: '' },
    sample: {
      file: 'hj-gift-ms.mp4', sha256: 'ed1baad9022978555143388539c36c96ab0f9e7efa0f48ea121116a20531bb11',
      lines: ['새해 인사, 아직 못 하셨죠?', '한줄뷰티 선물 세트예요. 리본까지 묶어 보내 드려요.', '고마운 분께, 먼저 건네 보세요.'],
    },
    needsPhoto: false,
    frame: {
      cuts: [cut(0, 3.4, 'chest', 'static', 1, 'left'), cut(3.4, 8.4, 'waist', 'static', 2, 'counter'), cut(8.4, 12.6, 'chest', 'static', 3, 'left'), cut(12.6, 15, 'close', 'static', null, 'left')],
      outfit: '살구색 도톰한 니트 크루넥 스웨터 · 아이보리 일자 바지 · 작은 금 귀걸이',
      outfitBy: { man: '살구색 도톰한 니트 크루넥 스웨터 · 베이지 일자 바지', girl: '살구색 도톰한 니트 크루넥 스웨터 · 연한 청바지', boy: '살구색 도톰한 니트 크루넥 스웨터 · 연한 청바지' },
      place: '짙은 초록 벽의 단정한 스튜디오 · 낮은 흰 테이블 · 따뜻한 금빛 조명',
      concept: '짙은 초록 벽 앞에서 상품 하나를 들어 보여 주고 건네는 장면',
    },
    pins: {
      style: 'a bright, festive and polished look for a modern Korean online shop: crisp clean key light on the presenter, a seamless deep emerald-green studio wall as rich and dark as pine leaves, warm golden accent light, clean saturated colour, deep focus with the background sharp, natural skin texture with no smoothing, vertical social format.',
      static: 'a seamless deep emerald-green studio wall and floor with no lettering, never bright or neon green, one low plain white table in front of {obj}, one soft pool of warm golden light on the wall behind {obj}, no plants, no lamps, no screens and no other products anywhere; one bright soft key light from the left, consistent white balance.',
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
