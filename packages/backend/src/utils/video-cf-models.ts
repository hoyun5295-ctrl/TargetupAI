/**
 * ★ 2026-12-19 C195 CT 영상 모델 표(설계서 docs/2026-12-19-c195-video-model-select-design.md §3-1)
 *
 * 영상 스튜디오 · 숏츠 CF · Team 한빛이 고르는 진행자 모델 17명 = 이 표 하나.
 *   - 엔진 글(대본 시스템 글 진행자 줄 · 프롬프트 시스템 글 사람 · 조립 참조 문장 · 말투 · 목소리 · 대명사)과
 *     엔진에 올리는 기준 시트 · 화면 검사(C-5) 시트가 모두 그 모델 칸을 읽는다.
 *   - 기본 모델(Ms.한줄) 칸 = C182 상수 글자 그대로(c182 고정 해시 시험이 보증).
 *   - 견적 form 에는 공개 칸만(이름 · 띠 · 업종 · 한 줄 · cfModelCards) · 엔진 글 · 파일 이름은 서버에만.
 * ⛔ 이 파일은 video-cf.ts · video-cf-tools.ts 의 값을 import 하지 않는다(그 둘이 이 표를 읽음 · 타입만 · 순환 0).
 * 자산 = assets/video-cf/models/<id>-{sheet,view,card}.jpg(다운로드 「영상 스튜디오 모델」 완성 그림에서 한 번 만듦 · 해시 = 상수 · 시험이 파일과 대조).
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { CfIndustry } from './video-cf';

export const CF_ASSET_DIR = path.join(__dirname, '../../assets/video-cf');

export interface CfAsset { file: string; sha256: string; mime: 'image/png' | 'image/jpeg' }
export type CfModelBand = 'young' | 'teen' | 'kid' | 'middle' | 'senior';
/** 모델 창 띠 칸(화면 · Team 같은 이름 · 견적 form.modelBands) */
export const CF_MODEL_BANDS: Record<CfModelBand, string> = { young: '20 ~ 30대', teen: '10대 학생', kid: '어린이', middle: '40 ~ 50대', senior: '60대 이상' };
export type CfModelNoun = 'woman' | 'man' | 'girl' | 'boy';

export interface CfModel {
  id: string;
  name: string;
  /** 카드 이름표(나이 · 분위기) */
  tag: string;
  band: CfModelBand;
  /** 10대 · 어린이 = 피부과 장면 거절(readCfBrief) */
  minor: boolean;
  /** 영어 글의 사람 낱말 · 대명사 · 레시피 옷 갈래 */
  noun: CfModelNoun;
  /** 한국어 목소리 글의 사람 낱말(그녀 · 그 · 그 아이) */
  ko: '그녀' | '그' | '그 아이';
  /** 어울리는 업종(권장 · 막지 않음 · 한빛 모델 표 · 카드) */
  fits: readonly CfIndustry[];
  /** 한 줄 소개(카드 · 한빛 모델 표) */
  note: string;
  /** 대본 시스템 글 「진행자는 늘 ○ 한 사람이다」의 ○ */
  planPerson: string;
  /** 프롬프트 시스템 글 첫 줄 「The presenter is ○」 */
  promptPerson: string;
  /** 조립 References 문장(얼굴 · 머리 · 체형 · 옷 · 배경 무시) · 큰따옴표 · 숫자 0 */
  sheetSentence: string;
  /** 목소리 앞 두 문장(한국어) · 끝 문장 「소리는 …」은 cfVoice 가 붙인다 */
  voice: string;
  /** Narrative 뒤 말투(영어) */
  tone: string;
  /** ★ C197 여러 명 엔진 글의 생김새 구절(영어 · 「the {call} is exactly the {noun} in the {ordinal} reference sheet: 이 구절」 · 한 명 글은 sheetSentence 그대로) */
  castLook: string;
  /** ★ C197 여러 명 오디오 글의 목소리 구절(한국어 · 「{부르는 말}는 이 구절로」 · 한 명 글은 voice 그대로) */
  castVoice: string;
  sheet: CfAsset;
  view: CfAsset;
  card: CfAsset;
  /**
   * ★ 1219 C196 숨김(Harold 「숨겨 (B안)」) = 모델 창 · 한빛 모델 표(견적 form) · 공개 그림 길 · 새 의뢰에서 빠짐.
   *   이미 접수한 일 · 시안의 완성(부모 시안의 저장 의뢰)은 findCfModel 로 그대로 읽힌다.
   */
  hidden?: true;
}

const jpg = (file: string, sha256: string): CfAsset => ({ file: `models/${file}`, sha256, mime: 'image/jpeg' });
const voice = (head: string, manner: string) => `${head} 서울 표준어를 쓰는 한국 사람의 자연스러운 억양과 또렷한 발음, ${manner}, 서두르지 않는 자연스러운 속도로 말한다.`;
const sheetOf = (noun: CfModelNoun, look: string) =>
  `the ${noun} is exactly the person in the two-view reference sheet, with the same face, the same facial features, ${look}. Use that sheet only for ${noun === 'man' || noun === 'boy' ? 'his' : 'her'} face, hair and build; ignore its outfit and its background.`;
const tone = (head: string) => `${head}, genuine and human, never shouting, never exaggerated.`;
const kidTone = (head: string) => `${head}, genuine and natural, never shouting, never exaggerated.`;
const ALL: readonly CfIndustry[] = ['beauty', 'fashion', 'food', 'commerce', 'clinic'];

export const CF_DEFAULT_MODEL_ID = 'ms-hanjul';

export const CF_MODELS: readonly CfModel[] = [
  {
    id: 'ms-hanjul', name: 'Ms.한줄', tag: '한줄로 대표 진행자', band: 'young', minor: false, noun: 'woman', ko: '그녀', fits: ALL,
    note: '단정한 단발 · 다정하고 밝은 20대 · 어느 업종에나',
    planPerson: 'Ms.한줄', promptPerson: 'one Korean woman in her twenties',
    // 기본 = C182 상수 글자 그대로(CF_SHEET_SENTENCE · CF_TONE · cfVoice 앞 두 문장 · 시트 v1)
    sheetSentence: 'the woman is exactly the person in the two-view reference sheet, with the same face, the same facial features and the same sleek chin-length dark-brown bob with a deep side part. Use that sheet only for her face and hair; ignore its outfit and its office background.',
    voice: voice('그녀는 다정한 목소리 톤의 부드럽고 귀여운 20대 한국 여성 목소리로 말한다.', '밝고 따뜻한 말투'),
    castLook: 'the same sleek chin-length dark-brown bob with a deep side part', castVoice: '다정한 목소리 톤의 부드럽고 귀여운 20대 한국 여성 목소리',
    tone: 'Warm, sweet, gentle and bright, genuine and human, never shouting, never exaggerated.',
    sheet: { file: 'ms-hanjul-sheet-v1.png', sha256: '50f12a9dca762b92463c7d8010e4a587c81270efd0f67684ac87e9b0bdf7ae24', mime: 'image/png' },
    view: jpg('ms-hanjul-view.jpg', 'f15a3bb9b8d8157e46a3f16549558d21b71bbfbf95a959c1dd80bc7113b0ce22'),
    card: jpg('ms-hanjul-card.jpg', 'd6590888ca5bd408ae158eb1449ff38cc81f097e1209397224aa6d375511d63b'),
  },
  {
    id: 'sera', name: '세라', tag: '도도한 20대 후반 모델', band: 'young', minor: false, noun: 'woman', ko: '그녀', fits: ['beauty', 'fashion'],
    note: '175cm 모델 몸매 · 세련되고 도도한 분위기 · 고급 뷰티 · 패션',
    planPerson: '세라(20대 후반 한국 여성 패션 모델 · 도도하고 세련됨)', promptPerson: 'one tall, elegant Korean female fashion model in her late twenties',
    sheetSentence: sheetOf('woman', 'the same glossy long dark-brown waves with a centre part and the same tall, slender fashion-model figure'),
    voice: voice('그녀는 차분하고 낮은 톤의 세련된 20대 후반 한국 여성 목소리로 말한다.', '자신감 있고 여유로운 말투'),
    castLook: 'the same glossy long dark-brown waves with a centre part and the same tall, slender fashion-model figure', castVoice: '차분하고 낮은 톤의 세련된 20대 후반 한국 여성 목소리',
    tone: tone('Cool, confident and elegant'),
    sheet: jpg('sera-sheet.jpg', '4ff0960ee9b8ba3153609f0976e5f4a493615285ebc1b920751e238227951c9d'), view: jpg('sera-view.jpg', '5b0f40c7f7feef04a55f3cc54ab772fcebe0f3344780a3b00dcfa0ff7b170f3b'), card: jpg('sera-card.jpg', 'd6faeea559ad7eba186d6535c93d6ca77299332a1f7fa71c3daa56a666f09ffd'),
    hidden: true,   // ★ 1219 C196 맞춤 제안 영상(결온 · 비키니)에서만 · 단정한 20대 여성 = 지안
  },
  {
    id: 'doyun', name: '도윤', tag: '부드러운 20대 후반 남성', band: 'young', minor: false, noun: 'man', ko: '그', fits: ['beauty', 'fashion', 'food', 'commerce', 'clinic'],
    note: '순한 눈매 · 동안 · 178cm 슬림 · 남성 화장품 · 패션 · 생활 커머스',
    planPerson: '도윤(20대 후반 한국 남성 · 부드럽고 순한 인상)', promptPerson: 'one soft-featured Korean man in his late twenties',
    sheetSentence: sheetOf('man', 'the same neat short black hair with soft bangs over the forehead and the same slim build'),
    voice: voice('그는 부드럽고 따뜻한 톤의 20대 후반 한국 남성 목소리로 말한다.', '다정하고 차분한 말투'),
    castLook: 'the same neat short black hair with soft bangs over the forehead and the same slim build', castVoice: '부드럽고 따뜻한 톤의 20대 후반 한국 남성 목소리',
    tone: tone('Soft, warm and friendly'),
    sheet: jpg('doyun-sheet.jpg', '3b6dd5ed08e9fd7f9e781d13c09c470c78a8c25eae35e0f548c11103b86fce27'), view: jpg('doyun-view.jpg', '56187cf79754396afb49f792b81a252836eb35c6f3a6a66e34ef7ed0633279a3'), card: jpg('doyun-card.jpg', 'a7625e1c239d2cde1564eabd81239f8bf6653d9b9d29bb1439c8a1318f68d349'),
  },
  {
    id: 'taehyun', name: '태현', tag: '탄탄한 30대 초반 모델', band: 'young', minor: false, noun: 'man', ko: '그', fits: ['fashion', 'beauty', 'commerce'],
    note: '186cm · 넓은 어깨 · 탄탄한 몸 · 남성 패션 · 그루밍 · 운동 상품',
    planPerson: '태현(30대 초반 한국 남성 모델 · 키 크고 탄탄함)', promptPerson: 'one tall, athletic Korean male model in his early thirties',
    sheetSentence: sheetOf('man', 'the same short black hair with short sides and the top swept back and the same tall athletic build with broad shoulders'),
    voice: voice('그는 낮고 안정된 톤의 30대 초반 한국 남성 목소리로 말한다.', '자신감 있고 여유로운 말투'),
    castLook: 'the same short black hair with short sides and the top swept back and the same tall athletic build with broad shoulders', castVoice: '낮고 안정된 톤의 30대 초반 한국 남성 목소리',
    tone: tone('Confident, calm and charismatic'),
    sheet: jpg('taehyun-sheet.jpg', '8e789a849af6950e5a73939b331dee69adb62882b3bdaa0bc59d4d8cf2fe69dd'), view: jpg('taehyun-view.jpg', 'fc5e031241ec71fe6acdb80b877631c78e738a3f69af21421b26a5e65ef514a4'), card: jpg('taehyun-card.jpg', '62e9713b6a648b6d4625abc7c0087de136846a07ec6b9dd4af20ab4c3365220a'),
  },
  {
    id: 'jian', name: '지안', tag: '단정한 20대 후반', band: 'young', minor: false, noun: 'woman', ko: '그녀', fits: ['beauty', 'fashion'],
    note: '긴 웨이브 · 차분하고 세련된 분위기 · 화장품 · 의류',
    planPerson: '지안(20대 후반 한국 여성 · 단정하고 세련됨)', promptPerson: 'one poised Korean woman in her late twenties',
    sheetSentence: sheetOf('woman', 'the same long soft dark-brown waves and the same slim build'),
    voice: voice('그녀는 맑고 차분한 톤의 20대 후반 한국 여성 목소리로 말한다.', '단정하고 상냥한 말투'),
    castLook: 'the same long soft dark-brown waves and the same slim build', castVoice: '맑고 차분한 톤의 20대 후반 한국 여성 목소리',
    tone: tone('Calm, graceful and sincere'),
    sheet: jpg('jian-sheet.jpg', 'd46b8a5c0f2b90b8ce910b33c31c8b6ab0d1f3b56a63bad0386400597196bbc5'), view: jpg('jian-view.jpg', 'f7281f7ceca09b2974b37a1cccc388bb6a89a25a7f8d82b54e403c6f8e0bdf5b'), card: jpg('jian-card.jpg', 'ca97707bb55e6e45fb1b4d1521af47f9ba077991a0d60c267b0f0b1613adfd36'),
  },
  {
    id: 'yujin', name: '유진', tag: '밝은 22살 대학생', band: 'young', minor: false, noun: 'woman', ko: '그녀', fits: ['beauty', 'fashion', 'food'],
    note: '밝은 갈색 레이어드 컷 · 시스루 앞머리 · 165cm · 색조 화장품 · 캐주얼 · 카페',
    planPerson: '유진(22살 한국 여성 대학생 · 밝고 발랄함)', promptPerson: 'one bright Korean college student woman in her early twenties',
    sheetSentence: sheetOf('woman', 'the same shoulder-length light-brown layered cut with see-through bangs and the same slim build'),
    voice: voice('그녀는 맑고 생기 있는 톤의 20대 초반 한국 여성 목소리로 말한다.', '발랄하고 친근한 말투'),
    castLook: 'the same shoulder-length light-brown layered cut with see-through bangs and the same slim build', castVoice: '맑고 생기 있는 톤의 20대 초반 한국 여성 목소리',
    tone: tone('Bright, fresh and cheerful'),
    sheet: jpg('yujin-sheet.jpg', '280d06ec4ed3db22054fdea5481771602725a2a508598bc3daea30562640b14a'), view: jpg('yujin-view.jpg', '8b48fd4ea74b973d5fb1cfaaa42405fc6d56767394e461ff495b55a9c6b0e3c0'), card: jpg('yujin-card.jpg', 'a563a968700e0f2b233289ad4698497bdc3bf06cc9a8a2de468061bebc7c8475'),
  },
  {
    id: 'junseo', name: '준서', tag: '스트릿 캐주얼 22살', band: 'young', minor: false, noun: 'man', ko: '그', fits: ['fashion', 'food', 'commerce'],
    note: '갈색 가르마 펌 · 180cm 탄탄한 체형 · 남성 의류 · 치킨 · 맥주 같은 외식',
    planPerson: '준서(22살 한국 남성 · 스트릿 캐주얼)', promptPerson: 'one trendy Korean man in his early twenties',
    sheetSentence: sheetOf('man', 'the same dark-brown parted perm and the same lean, muscular build'),
    voice: voice('그는 밝고 시원한 톤의 20대 초반 한국 남성 목소리로 말한다.', '경쾌하고 친근한 말투'),
    castLook: 'the same dark-brown parted perm and the same lean, muscular build', castVoice: '밝고 시원한 톤의 20대 초반 한국 남성 목소리',
    tone: tone('Upbeat, easy-going and friendly'),
    sheet: jpg('junseo-sheet.jpg', '5d1c8a39d695c264c17995d18dae35d3f68126161e662e797682e42cebd54092'), view: jpg('junseo-view.jpg', '4fa906e213999116b454d21f65f34d4d97dd678165404b73ccd26f5eca3fee1b'), card: jpg('junseo-card.jpg', '52057ac722f4815954365143c810b18963048f926a09ff60a80b98d2fe239f94'),
  },
  {
    id: 'boram', name: '보람', tag: '33살 · 플러스 사이즈', band: 'young', minor: false, noun: 'woman', ko: '그녀', fits: ['fashion', 'beauty', 'commerce'],
    note: '긴 검은 로우 포니테일 · 163cm · 77 사이즈 · 빅사이즈 의류 · 뷰티 · 생활 커머스',
    planPerson: '보람(33살 한국 여성 · 플러스 사이즈 · 밝고 당당함)', promptPerson: 'one confident plus-size Korean woman in her early thirties',
    sheetSentence: sheetOf('woman', 'the same long black hair in a low ponytail and the same curvy plus-size build'),
    voice: voice('그녀는 따뜻하고 밝은 톤의 30대 초반 한국 여성 목소리로 말한다.', '당당하고 친근한 말투'),
    castLook: 'the same long black hair in a low ponytail and the same curvy plus-size build', castVoice: '따뜻하고 밝은 톤의 30대 초반 한국 여성 목소리',
    tone: tone('Warm, confident and cheerful'),
    sheet: jpg('boram-sheet.jpg', '9ed4c61839d9037a2acb3e2f4af59e7289d66d755b3e1532a98aa5dd47e13514'), view: jpg('boram-view.jpg', '281d4caf79e6e74f438b0c5dd1e14e0a01815595f8e642647059d21d0cf224a4'), card: jpg('boram-card.jpg', '3e697dcf5d24253fc004aa58c2142517eb28f3f82196480e00b5fc98ecdcc561'),
  },
  {
    id: 'jiho', name: '지호', tag: '17살 고등학생 남학생', band: 'teen', minor: true, noun: 'boy', ko: '그', fits: ['fashion', 'food', 'commerce'],
    note: '단정한 짧은 검은 머리 · 176cm · 학생 의류 · 간식 · 학용품',
    planPerson: '지호(17살 한국 남자 고등학생)', promptPerson: 'one Korean teenage boy of about seventeen',
    sheetSentence: sheetOf('boy', 'the same neat short black hair and the same slim teenage build'),
    voice: voice('그는 맑고 풋풋한 톤의 10대 후반 한국 남학생 목소리로 말한다.', '밝고 솔직한 말투'),
    castLook: 'the same neat short black hair and the same slim teenage build', castVoice: '맑고 풋풋한 톤의 10대 후반 한국 남학생 목소리',
    tone: kidTone('Fresh, bright and sincere'),
    sheet: jpg('jiho-sheet.jpg', '57ac76b393a60d4bc0287a2812893c9e3640257aedae5f0134b88fda0b6772a9'), view: jpg('jiho-view.jpg', 'f70e1cf60583a67283aeee7cb4b0442b24bf36e86206ae39386a067df5169c3b'), card: jpg('jiho-card.jpg', '38872a944605a78cfeff06858c9de9ddf03d6b6a077f72426ecc593d2f788051'),
  },
  {
    id: 'seoyeon', name: '서연', tag: '17살 고등학생 여학생', band: 'teen', minor: true, noun: 'girl', ko: '그녀', fits: ['beauty', 'fashion', 'food', 'commerce'],
    note: '어깨 아래 검은 생머리 · 가벼운 앞머리 · 163cm · 10대 화장품 · 의류 · 간식',
    planPerson: '서연(17살 한국 여자 고등학생)', promptPerson: 'one Korean teenage girl of about seventeen',
    sheetSentence: sheetOf('girl', 'the same straight black hair past the shoulders with light bangs and the same slim teenage build'),
    voice: voice('그녀는 맑고 산뜻한 톤의 10대 후반 한국 여학생 목소리로 말한다.', '밝고 상냥한 말투'),
    castLook: 'the same straight black hair past the shoulders with light bangs and the same slim teenage build', castVoice: '맑고 산뜻한 톤의 10대 후반 한국 여학생 목소리',
    tone: kidTone('Fresh, bright and sincere'),
    sheet: jpg('seoyeon-sheet.jpg', '24b3d65cdf9f9066b5b255c5e257f61dc82082e260cfc8c1fd414ef838c754e1'), view: jpg('seoyeon-view.jpg', 'a508bd3b21d791db1130221280a852e2a84821bf5f0d097ba5ff3981f092145a'), card: jpg('seoyeon-card.jpg', 'fcc7fbd8a947fd594287b4d9230ff1cffc7215086d0a8a5e5cb136d22664b674'),
  },
  {
    id: 'siwoo', name: '시우', tag: '10살 남자아이', band: 'kid', minor: true, noun: 'boy', ko: '그 아이', fits: ['food', 'commerce', 'fashion'],
    note: '앞머리 있는 짧은 검은 머리 · 140cm · 간식 · 장난감 · 아동복',
    planPerson: '시우(10살 한국 남자아이)', promptPerson: 'one Korean boy of about ten',
    sheetSentence: sheetOf('boy', 'the same short black hair with bangs and the same small child build'),
    voice: voice('그 아이는 해맑고 또랑또랑한 10살 한국 남자아이 목소리로 말한다.', '신나고 귀여운 말투'),
    castLook: 'the same short black hair with bangs and the same small child build', castVoice: '해맑고 또랑또랑한 10살 한국 남자아이 목소리',
    tone: kidTone('Playful, bright and innocent'),
    sheet: jpg('siwoo-sheet.jpg', '5bea8e9d8298a67aca4615a828ae4e9b5255c2d52cd513ade302ca24a9344aa9'), view: jpg('siwoo-view.jpg', '4498d9e4b092714c327d1ad6218c36f85b9b28d3c8d0b55543f0e28334b43a0d'), card: jpg('siwoo-card.jpg', 'dfa375fa730e722222520c725f165f15da2c60d2969a90a7bb97de1b5289f82e'),
  },
  {
    id: 'haeun', name: '하은', tag: '10살 여자아이', band: 'kid', minor: true, noun: 'girl', ko: '그 아이', fits: ['food', 'commerce', 'fashion'],
    note: '어깨 길이 검은 머리 · 가벼운 앞머리 · 138cm · 간식 · 아동복 · 생활용품',
    planPerson: '하은(10살 한국 여자아이)', promptPerson: 'one Korean girl of about ten',
    sheetSentence: sheetOf('girl', 'the same shoulder-length black hair with light bangs and the same small child build'),
    voice: voice('그 아이는 해맑고 또랑또랑한 10살 한국 여자아이 목소리로 말한다.', '신나고 귀여운 말투'),
    castLook: 'the same shoulder-length black hair with light bangs and the same small child build', castVoice: '해맑고 또랑또랑한 10살 한국 여자아이 목소리',
    tone: kidTone('Playful, bright and innocent'),
    sheet: jpg('haeun-sheet.jpg', '57cd770193c184c863dba8958423d2eb291de8d736056cc026e330521bee0a46'), view: jpg('haeun-view.jpg', '0b83e5fe11f6dcd850480687cadc90d17447fe5e67337776143f46d5d201708e'), card: jpg('haeun-card.jpg', '7e7beff6e766a708d95cf87b9bbcefd8a9fac083d4c9627802381b75c8b51f3c'),
  },
  {
    id: 'hyungjun', name: '형준', tag: '45살 셰프 · 사장님', band: 'middle', minor: false, noun: 'man', ko: '그', fits: ['food'],
    note: '짧게 다듬은 수염 · 176cm 듬직한 체형 · 맛집 · 가맹점 · 사장님이 직접 소개',
    planPerson: '형준(45살 한국 남성 셰프 겸 식당 사장님)', promptPerson: 'one Korean man in his mid forties who is a chef and restaurant owner',
    sheetSentence: sheetOf('man', 'the same neat short black hair, the same short trimmed beard and the same broad, sturdy build'),
    voice: voice('그는 굵고 믿음직한 톤의 40대 한국 남성 목소리로 말한다.', '정직하고 따뜻한 말투'),
    castLook: 'the same neat short black hair, the same short trimmed beard and the same broad, sturdy build', castVoice: '굵고 믿음직한 톤의 40대 한국 남성 목소리',
    tone: tone('Warm, proud and trustworthy'),
    sheet: jpg('hyungjun-sheet.jpg', '20afa8add54d173922c028196753964068218754d859200efcdc596dba0bc040'), view: jpg('hyungjun-view.jpg', '13823b6e17bf7babb57b423ae3f5889e5cf4b3097d00983c518605f958ef8a88'), card: jpg('hyungjun-card.jpg', '52e060812fbe3ed77d634ffcfa2163c1b1292385a9864666c43949e93c993650'),
  },
  {
    id: 'mikyung', name: '미경', tag: '48살 어머니', band: 'middle', minor: false, noun: 'woman', ko: '그녀', fits: ['food', 'commerce', 'beauty', 'clinic'],
    note: '갈색 웨이브 펌 · 162cm · 장보기 · 생활용품 · 반찬 · 4050 뷰티',
    planPerson: '미경(48살 한국 여성 · 다정한 어머니)', promptPerson: 'one warm Korean mother in her late forties',
    sheetSentence: sheetOf('woman', 'the same shoulder-length natural brown wave perm and the same average build'),
    voice: voice('그녀는 포근하고 차분한 톤의 40대 후반 한국 여성 목소리로 말한다.', '다정하고 믿음 가는 말투'),
    castLook: 'the same shoulder-length natural brown wave perm and the same average build', castVoice: '포근하고 차분한 톤의 40대 후반 한국 여성 목소리',
    tone: tone('Warm, kind and trustworthy'),
    sheet: jpg('mikyung-sheet.jpg', '9761048b1528e7ea0332026a3d7d35f81689c47e4f966a1f2043bb5eaec586fe'), view: jpg('mikyung-view.jpg', '56b8ed823efdad77583a7bca77a569a29bd1ea6fa4996e373dc842b1fd7ae4b2'), card: jpg('mikyung-card.jpg', '36b5bfcc8bf6d1842af88202678c4c03e0e997d3e46293bf9533c20a9e647d97'),
  },
  {
    id: 'junghoon', name: '정훈', tag: '52살 아버지', band: 'middle', minor: false, noun: 'man', ko: '그', fits: ['food', 'commerce', 'fashion', 'clinic'],
    note: '희끗한 옆머리 · 단정한 옆가르마 · 175cm · 가족 외식 · 생활 · 중년 남성 의류',
    planPerson: '정훈(52살 한국 남성 · 듬직한 아버지)', promptPerson: 'one dependable Korean father in his early fifties',
    sheetSentence: sheetOf('man', 'the same short black hair with slightly grey sides and a neat side part and the same sturdy build'),
    voice: voice('그는 안정되고 따뜻한 톤의 50대 초반 한국 남성 목소리로 말한다.', '차분하고 믿음 가는 말투'),
    castLook: 'the same short black hair with slightly grey sides and a neat side part and the same sturdy build', castVoice: '안정되고 따뜻한 톤의 50대 초반 한국 남성 목소리',
    tone: tone('Calm, warm and dependable'),
    sheet: jpg('junghoon-sheet.jpg', '0829cab38881545ee3729743bbb0701611dee596ed391441174c5dc11dd6f96c'), view: jpg('junghoon-view.jpg', '7d647ff4681bcd08270fcb3cee53ed8fb11d898adbc03735329dbdff28b87c73'), card: jpg('junghoon-card.jpg', 'a124c30d199a03ca6b35cc49f51d585f896866899bc7543d86f3be6e522f3638'),
  },
  {
    id: 'youngsook', name: '영숙', tag: '68살 할머니', band: 'senior', minor: false, noun: 'woman', ko: '그녀', fits: ['food', 'commerce', 'clinic'],
    note: '짧은 회색 파마머리 · 155cm · 명절 선물 · 건강식품 · 가족 외식',
    planPerson: '영숙(68살 한국 할머니)', promptPerson: 'one Korean grandmother in her late sixties',
    sheetSentence: sheetOf('woman', 'the same short grey curly perm and the same small build'),
    voice: voice('그녀는 포근하고 정겨운 톤의 60대 후반 한국 할머니 목소리로 말한다.', '느긋하고 다정한 말투'),
    castLook: 'the same short grey curly perm and the same small build', castVoice: '포근하고 정겨운 톤의 60대 후반 한국 할머니 목소리',
    tone: tone('Gentle, warm and kindly'),
    sheet: jpg('youngsook-sheet.jpg', 'bef0f52d8a501ee7571736cd229616e86a6e1b66afc49528d845be9767169302'), view: jpg('youngsook-view.jpg', '15139233aa2acd7206e3fdaf4c25e27390262c2bbe8537700097bdc7253be7cd'), card: jpg('youngsook-card.jpg', '43ade4e14739cf4fb82e2baf7567d17e18c0781ebcd9881cafd2539d8484a8e0'),
  },
  {
    id: 'gilsu', name: '길수', tag: '72살 할아버지', band: 'senior', minor: false, noun: 'man', ko: '그', fits: ['food', 'commerce'],
    note: '짧은 백발 · 168cm 마른 체형 · 명절 선물 · 건강식품 · 전통 먹거리',
    planPerson: '길수(72살 한국 할아버지)', promptPerson: 'one Korean grandfather in his early seventies',
    sheetSentence: sheetOf('man', 'the same short white hair and the same slim build'),
    voice: voice('그는 너그럽고 정겨운 톤의 70대 초반 한국 할아버지 목소리로 말한다.', '느긋하고 다정한 말투'),
    castLook: 'the same short white hair and the same slim build', castVoice: '너그럽고 정겨운 톤의 70대 초반 한국 할아버지 목소리',
    tone: tone('Gentle, warm and kindly'),
    sheet: jpg('gilsu-sheet.jpg', '202c0a3668c797dd973e33602baf56d3f657a982c9f36ecb52ad10cc0317bd11'), view: jpg('gilsu-view.jpg', 'ac677e91d6683b5c602b0ade500b7a4d915ff401797efc118f947ef5dbf9c50b'), card: jpg('gilsu-card.jpg', '8931e4432af10dd6b0704b5c80e37928be364a8cca6ccd719b22b0b9db9add4c'),
  },
];

const BY_ID = new Map(CF_MODELS.map((m) => [m.id, m]));
export const CF_DEFAULT_MODEL: CfModel = BY_ID.get(CF_DEFAULT_MODEL_ID)!;
/** 표에 있는 id 의 모델 · 아니면 null(의뢰 · plan 읽기의 판정) */
export const findCfModel = (id: unknown): CfModel | null => (typeof id === 'string' ? BY_ID.get(id) ?? null : null);
/** 일 · 의뢰의 모델(값 없음 · 모르는 값 = 기본) */
export const cfModelOf = (id: unknown): CfModel => findCfModel(id) ?? CF_DEFAULT_MODEL;
/** 새로 고를 수 있는 모델(숨김 = null) · 새 의뢰(readCfBrief) · 공개 그림 길의 판정 */
export const pickableCfModel = (id: unknown): CfModel | null => {
  const m = findCfModel(id);
  return m && !m.hidden ? m : null;
};

/** 영어 글 대명사(woman · girl = she · man · boy = he) */
export interface CfPronouns { sub: string; Sub: string; obj: string; pos: string }
export const cfPronouns = (m: Pick<CfModel, 'noun'>): CfPronouns => (m.noun === 'man' || m.noun === 'boy'
  ? { sub: 'he', Sub: 'He', obj: 'him', pos: 'his' }
  : { sub: 'she', Sub: 'She', obj: 'her', pos: 'her' });

const assetCache = new Map<string, boolean>();
/** 자산 파일 해시 = 상수(바뀐 시트 · 표시로 몰래 돌지 않게 · ★ C195 video-cf-tools.ts 에서 옮김 · tools 가 다시 내보냄) */
export function cfAssetOk(asset: { file: string; sha256: string }): boolean {
  const hit = assetCache.get(asset.file);
  if (hit !== undefined) return hit;
  let ok = false;
  try { ok = crypto.createHash('sha256').update(fs.readFileSync(path.join(CF_ASSET_DIR, asset.file))).digest('hex') === asset.sha256; } catch { ok = false; }
  assetCache.set(asset.file, ok);
  return ok;
}

const modelReady = (m: CfModel) => cfAssetOk(m.sheet) && cfAssetOk(m.card) && cfAssetOk(m.view);
/** 견적 form 의 모델 카드(공개 칸만 · 자산 해시가 맞는 모델만 · v = 카드 해시 앞 8자 = 그림 주소 캐시 열쇠) */
export const cfModelCards = () => CF_MODELS.filter((m) => !m.hidden && modelReady(m)).map((m) => ({
  id: m.id, name: m.name, tag: m.tag, band: m.band, minor: m.minor, fits: [...m.fits], note: m.note, isDefault: m.id === CF_DEFAULT_MODEL_ID, v: m.card.sha256.slice(0, 8),
}));
/** 공개 그림 길의 파일(표 id · card | view 만 · 해시가 맞을 때만 · 아니면 null = 404) */
export function cfModelImageOf(id: unknown, kind: unknown): CfAsset | null {
  const m = pickableCfModel(id);
  if (!m || (kind !== 'card' && kind !== 'view')) return null;
  const a = m[kind];
  return cfAssetOk(a) ? a : null;
}
