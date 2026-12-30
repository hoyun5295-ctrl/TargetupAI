/**
 * ★ 2026-12-28 C214 CT 음원 스튜디오 예시 열둘(설계서 docs/2026-12-28-c214-video-studio-2-audio-studio-design.md §14-2)
 *   고객이 처음 보는 것 = 쓰임새별 예시를 듣고 고르기. 고른 예시의 엔진 글(sound)이 고객 곡에도 그대로 들어간다(utils/audio-studio.ts musicPromptOf).
 *   소리 길이 · 파형 = audio-example-sounds.json(scripts/import-audio-examples.ts 가 실제 소리에서 잼) · 파일 = 프론트 public/hub/audio/<id>.mp3 · <id>.webp
 *   소리가 없는 예시는 내려 주지 않는다. 브랜드 = 우리 이름을 딴 넷(한줄웨어 · 한줄뷰티 · 한줄카페 · 한줄의원 · Harold 1229) · 실제 상표를 쓰지 않는다.
 */
import type { AudioVoice } from '../utils/audio-engine';
import type { AudioMood } from '../utils/audio-studio';
import sounds from './audio-example-sounds.json';

interface Base { id: string; /** 쓰임새 = 카드 이름 */ title: string; /** 느낌 이름 */ badge: string; /** 「무엇을 알리나요」 칸 보기 */ hint: string; brand: string }
export type AudioExample =
  | (Base & { kind: 'song'; mood: AudioMood; /** 엔진에 넘기는 악기 · 박자 */ sound: string; text: string })
  | (Base & { kind: 'bgm'; mood: AudioMood; sound: string })
  | (Base & { kind: 'voice'; voice: AudioVoice; /** 읽을 글 목표 글자 수 */ chars: number; text: string });

export const AUDIO_EXAMPLES: AudioExample[] = [
  {
    kind: 'song', id: 'song-new', title: '신상품이 나왔을 때', badge: '밝고 경쾌한', hint: '예) 울 케이블 니트', brand: '한줄웨어', mood: 'bright',
    sound: 'strummed acoustic guitar, hand claps, a bouncy bass and light drums, mid-tempo around 112 BPM',
    text: '[앞부분]\n찬바람 솔솔 부는 아침\n포근한 니트 꺼내 입고\n거울 앞에서 한 바퀴\n기분 좋게 나서요\n\n[후렴]\n입어 봐요 한줄웨어\n포근해요 한줄웨어\n오늘도 내일도 함께\n한줄웨어',
  },
  {
    kind: 'song', id: 'song-open', title: '매장을 열었을 때', badge: '따뜻한', hint: '예) 성수 쇼룸', brand: '한줄웨어', mood: 'warm',
    sound: 'warm piano, acoustic guitar, soft strings and brushed drums with a gentle lift in the chorus, around 96 BPM',
    text: '[앞부분]\n골목 끝에 불이 켜지고\n새로운 문이 열려요\n천천히 둘러보세요\n기다리고 있었어요\n\n[후렴]\n어서 와요 한줄웨어\n반가워요 한줄웨어\n오늘 처음 만나는 곳\n한줄웨어',
  },
  {
    kind: 'song', id: 'song-sale', title: '할인 행사를 알릴 때', badge: '힘 있는', hint: '예) 겨울 감사 세일', brand: '한줄뷰티', mood: 'power',
    sound: 'punchy drums, driving electric guitar, brass hits and crowd claps, around 128 BPM',
    text: '[앞부분]\n기다리던 그날이 왔어\n한 해의 고마움을 담아\n망설였던 그것까지\n지금 담아 보세요\n\n[후렴]\n달려와요 한줄뷰티\n놓치지 마 한줄뷰티\n감사 세일 시작해요\n한줄뷰티',
  },
  {
    kind: 'song', id: 'song-season', title: '계절 메뉴 · 시즌 상품', badge: '귀여운', hint: '예) 메이플 크림 라떼', brand: '한줄카페', mood: 'cute',
    sound: 'pizzicato strings, toy piano, finger snaps and a soft upright bass, around 104 BPM',
    text: '[앞부분]\n낙엽이 톡톡 떨어지면\n달콤한 향이 퍼져요\n두 손에 꼭 쥔 한 잔\n크림이 사르르\n\n[후렴]\n한 모금 한줄카페\n또 한 모금 한줄카페\n이 계절이 가기 전에\n한줄카페',
  },
  { kind: 'bgm', id: 'bgm-calm', title: '상품을 차분히 보여 줄 때', badge: '잔잔한 피아노', hint: '', brand: '한줄뷰티', mood: 'calm', sound: 'felt piano with a very soft pad and a few warm cello notes, around 72 BPM' },
  { kind: 'bgm', id: 'bgm-city', title: '옷 · 패션을 세련되게', badge: '세련된 시티팝', hint: '', brand: '한줄웨어', mood: 'city', sound: 'clean funk guitar, round bass, electric piano and tight drums, city-pop groove around 108 BPM' },
  { kind: 'bgm', id: 'bgm-cafe', title: '매장 · 카페에 틀어 둘 때', badge: '따뜻한 기타', hint: '', brand: '한줄카페', mood: 'warm', sound: 'fingerpicked nylon guitar, soft upright bass and brushed drums, relaxed bossa feel around 88 BPM' },
  { kind: 'bgm', id: 'bgm-event', title: '큰 행사 · 이벤트', badge: '힘 있는 드럼', hint: '', brand: '한줄웨어', mood: 'power', sound: 'big live drums, stomps, claps and bright synth stabs building to a strong drop, around 126 BPM' },
  {
    kind: 'voice', id: 'voice-product', title: '상품 소개', badge: '따뜻한 여성', hint: '예) 앰버 세럼', brand: '한줄뷰티', voice: 'warm', chars: 70,
    text: '깊어지는 계절, 화장대 위에 작은 병 하나를 올려 두었습니다. 부드럽게 퍼지는 향, 천천히 시작하는 아침. 한줄뷰티 앰버 세럼.',
  },
  {
    kind: 'voice', id: 'voice-event', title: '행사 안내', badge: '밝은 남성', hint: '예) 한줄웨어 어텀 위크', brand: '한줄웨어', voice: 'bright', chars: 90,
    text: '가을이 왔습니다! 한줄웨어가 준비한 어텀 위크, 새로 들어온 니트를 가장 먼저 만나 보세요. 이번 주말까지 가까운 매장에서 기다리겠습니다. 한줄웨어.',
  },
  {
    kind: 'voice', id: 'voice-store', title: '매장 · 병원 안내 방송', badge: '또렷한 여성', hint: '예) 접수와 대기 안내', brand: '한줄의원', voice: 'clear', chars: 110,
    text: '오늘도 한줄의원을 찾아 주신 고객님, 고맙습니다. 접수를 마치신 분은 대기실에서 편안히 기다려 주세요. 순서가 되면 성함을 불러 드리겠습니다. 궁금한 점은 언제든 말씀해 주세요. 한줄의원이었습니다.',
  },
  {
    kind: 'voice', id: 'voice-birthday', title: '생일 · 기념일 인사', badge: '차분한 남성', hint: '예) 생일 달 음료 쿠폰', brand: '한줄카페', voice: 'calm', chars: 80,
    text: '생일을 진심으로 축하드립니다. 오늘은 좋아하는 음료 한 잔과 함께 천천히 쉬어 가세요. 한줄카페가 작은 선물을 준비해 두었습니다. 한줄카페.',
  },
];

type Sound = { seconds: number; peaks: number[] };
const SOUNDS = sounds as Record<string, Sound>;
/** 예시 하나(종류가 같을 때만 · 없음 = null) */
export const audioExampleOf = (id: unknown, kind: unknown): AudioExample | null => AUDIO_EXAMPLES.find((e) => e.id === id && e.kind === kind) ?? null;
/** 화면에 내려 주는 예시(소리가 있는 것만 · 엔진 글은 빼고) */
export const audioExamplesView = () => AUDIO_EXAMPLES.filter((e) => Object.hasOwn(SOUNDS, e.id)).map((e) => ({
  id: e.id, kind: e.kind, title: e.title, badge: e.badge, hint: e.hint, brand: e.brand, mood: e.kind === 'voice' ? '' : e.mood, voice: e.kind === 'voice' ? e.voice : '',
  text: e.kind === 'bgm' ? '' : e.text, ...SOUNDS[e.id],
}));
