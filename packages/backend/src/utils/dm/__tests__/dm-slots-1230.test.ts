/**
 * ★ 1230 C220 1차 — 받은 사람만 참여(recipientsOnly) · 지난 시간 판정(slotOpen) · 설문 · 투표의 답(dmAnswerText · 목록 · 엑셀 · 고객 상세)
 * 설계서 docs/2026-12-29-c220-template-looks-design.md §7
 */
import { describe, it, expect } from 'vitest';
import { recipientsOnly, slotOpen, slotText } from '../dm-interaction-core';
import { dmAnswerText, summarizeDmResponse } from '../dm-tracking';
import { buildResponseExportRows } from '../dm-interaction';

const slots = { skin: { look: 'slots' }, entry: 'token_only', questions: [
  { id: 'date', type: 'single', required: true, question: '날짜', options: ['2027-01-05', '2027-01-06'] },
  { id: 'time', type: 'single', required: true, question: '시간', options: ['10:00', '14:00'] },
] };
const kst = (s: string) => Date.parse(`${s}:00+09:00`);

describe('받은 사람만', () => {
  it('entry 없음 = 누구나(지금 그대로) · 룰렛은 앞 판정 그대로', () => {
    expect(recipientsOnly({ type: 'survey', props: {} })).toBe(false);
    expect(recipientsOnly({ type: 'limited_quantity', props: { total_quantity: 3 } })).toBe(false);
    expect(recipientsOnly({ type: 'lucky_draw', props: { entry: 'token_only' } })).toBe(false);
    expect(recipientsOnly({ type: 'roulette', props: {} })).toBe(false);
    expect(recipientsOnly({ type: 'roulette', props: { win_mode: 'mixed' } })).toBe(true);
    expect(recipientsOnly({ type: 'survey', props: slots })).toBe(true);
    expect(recipientsOnly({ type: 'limited_quantity', props: { entry: 'token_only' } })).toBe(true);
    expect(recipientsOnly(undefined)).toBe(false);
  });
});

describe('지난 시간', () => {
  it('목록에 있고 한국 시각으로 아직 안 지난 것만', () => {
    expect(slotOpen(slots, '2027-01-05', '14:00', kst('2027-01-05T13:59'))).toBe(true);
    expect(slotOpen(slots, '2027-01-05', '14:00', kst('2027-01-05T14:00'))).toBe(false);
    expect(slotOpen(slots, '2027-01-05', '14:00', kst('2027-01-06T00:00'))).toBe(false);
    expect(slotOpen(slots, '2027-01-07', '14:00', 0)).toBe(false);
    expect(slotOpen(slots, '2027-01-05', '15:00', 0)).toBe(false);
    expect(slotOpen(slots, undefined, undefined, 0)).toBe(false);
  });
  it('보이는 글', () => { expect(slotText('2027-01-05', '14:00')).toBe('1/5 화 14:00'); });
});

describe('답', () => {
  const survey = { questions: [{ id: 'a', question: '색' }, { question: '이유' }, { id: 'c', question: '별점' }] };
  it('설문 = 질문 순서 · 빈 답 자리는 - · 딸려 온 전화번호 · 동의는 안 섞임', () => {
    expect(dmAnswerText('survey', { phone: '01000000000', consent: true, q_c: '5', q_a: '파랑, 노랑' }, survey)).toBe('파랑, 노랑 / - / 5');
    expect(dmAnswerText('survey', { q_1: '따뜻해서', q_a: '파랑' }, survey)).toBe('파랑 / 따뜻해서 / -');
    expect(dmAnswerText('survey', { phone: '01000000000' }, survey)).toBe('');
  });
  it('투표 = 화면이 보내는 option_ids 를 선택지 글로 · id 없는 선택지는 순번', () => {
    const poll = { options: [{ id: 'x', label: '니트' }, { label: '코트' }] };
    expect(dmAnswerText('poll', { option_ids: ['x', '1'] }, poll)).toBe('니트, 코트');
    expect(summarizeDmResponse('poll', { option_ids: ['x'] }, poll)).toBe('투표 선택: 니트');
    expect(summarizeDmResponse('poll', { option_ids: ['지운 것'] }, poll)).toBe('투표 참여');
  });
  it('희망 시간 = 날짜 요일 시간', () => {
    expect(dmAnswerText('survey', { q_date: '2027-01-05', q_time: '14:00' }, slots)).toBe('1/5 화 14:00');
    expect(summarizeDmResponse('survey', { q_date: '2027-01-05', q_time: '14:00' }, slots)).toBe('설문 답변: 1/5 화 14:00');
  });
  it('props 없음(지운 블록) · 다른 블록 = 지금 글 그대로', () => {
    expect(summarizeDmResponse('survey', { q_a: '파랑' })).toBe('설문 답변: 파랑');
    expect(summarizeDmResponse('instant_coupon', {}, {})).toBe('쿠폰 수령');
    expect(dmAnswerText('roulette', { spin_result: { label: '1등' } }, {})).toBe('');
  });
  it('엑셀 = 기존 칸 순서 그대로 · 맨 뒤에 답', () => {
    const [row] = buildResponseExportRows([{ id: '1', section_type: 'survey', response_data: {}, occurred_at: 't', answer: '파랑' }], []);
    expect(Object.keys(row)).toEqual(['이름', '전화', '이메일', '회원여부', '참여섹션', '참여시각', '당첨여부', '당첨등급', '답']);
    expect(row.답).toBe('파랑');
  });
});
