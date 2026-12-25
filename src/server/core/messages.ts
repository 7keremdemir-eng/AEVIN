import { z } from 'zod';
import { TARGETS, TURN_SECONDS } from '../../shared/options';
import { AVATARS, CHAT_MAX, NAME_MAX, NAME_MIN, PRANKS, REACTIONS } from '../../shared/social';

/** Görünmez ve denetim karakterlerini atıp boşlukları sadeleştirir. */
const cleanText = (text: string): string =>
  text
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cs}\p{Co}\u00ad\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/gu, ' ')
    // Üst üste bindirilmiş aşırı aksanlar ("zalgo") satırları taşırır.
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();

const ids = <T extends string>(list: readonly { id: T }[]) =>
  z.enum(list.map((item) => item.id) as [T, ...T[]]);

const code = z
  .string()
  .max(12)
  .transform((c) => c.toUpperCase().replace(/[^A-Z0-9]/g, ''));
const side = z.union([z.literal(0), z.literal(1)]);
const seed = z.string().regex(/^[0-9a-f]{16,64}$/);
const chatText = z
  .string()
  .max(CHAT_MAX * 2)
  .transform(cleanText)
  .pipe(z.string().min(1).max(CHAT_MAX));

export const nameSchema = z
  .string()
  .max(64)
  .transform(cleanText)
  .pipe(
    z
      .string()
      .min(NAME_MIN, `Takma ad en az ${NAME_MIN} harf olmalı`)
      .max(NAME_MAX, `Takma ad en fazla ${NAME_MAX} harf olabilir`)
      .regex(
        /^[\p{L}\p{N}][\p{L}\p{N} ._'-]*$/u,
        'Takma adda yalnızca harf, rakam, boşluk ve . _ - kullanılabilir',
      ),
  );
const avatar = z.enum(AVATARS);

const rules = z.object({
  noHitAndRun: z.boolean(),
  tripleGame: z.boolean(),
  cube: z.boolean(),
  playOpeningDice: z.boolean(),
  winnerStarts: z.boolean(),
});

const options = z.object({
  target: z.number().refine((n) => (TARGETS as readonly number[]).includes(n)),
  turnSeconds: z.number().refine((n) => (TURN_SECONDS as readonly number[]).includes(n)),
  visibility: z.enum(['public', 'private']),
  ranked: z.boolean(),
  spectatorChat: z.boolean(),
  rules,
});

const auto = z.object({
  roll: z.boolean(),
  bearOff: z.boolean(),
  forced: z.boolean(),
  done: z.boolean(),
});

const botLevel = z.enum(['easy', 'medium', 'hard']);

/** Cevap beklenen istekler: istemci `id` gönderir, sunucu `{t:'r', id}` ile yanıtlar. */
const requests = [
  z.object({ t: z.literal('register'), name: nameSchema, avatar }),
  z.object({ t: z.literal('profile.update'), name: nameSchema, avatar }),
  z.object({ t: z.literal('device.code') }),
  z.object({ t: z.literal('device.link'), code: z.string().max(16) }),
  z.object({ t: z.literal('logout') }),
  z.object({ t: z.literal('room.create'), options, bot: botLevel.optional(), seed }),
  z.object({ t: z.literal('room.quick'), seed }),
  z.object({ t: z.literal('room.enter'), code }),
  z.object({ t: z.literal('room.sit'), seed }),
  z.object({ t: z.literal('room.invite'), to: z.string().max(40) }),
  z.object({ t: z.literal('leaderboard'), period: z.enum(['all', 'month', 'week']) }),
  z.object({ t: z.literal('profile'), user: z.string().max(40) }),
  z.object({ t: z.literal('replay'), match: z.string().max(40) }),
  z.object({ t: z.literal('hint') }),
] as const;

const notices = [
  z.object({ t: z.literal('hello'), v: z.number(), token: z.string().max(100).optional() }),
  z.object({ t: z.literal('ping'), at: z.number() }),
  z.object({ t: z.literal('lobby.watch'), on: z.boolean() }),
  z.object({ t: z.literal('lobby.chat'), text: chatText }),
  z.object({ t: z.literal('room.exit') }),
  z.object({ t: z.literal('room.stand') }),
  z.object({ t: z.literal('room.bot'), level: botLevel }),
  z.object({ t: z.literal('auto'), auto }),
  z.object({ t: z.literal('torpil'), on: z.boolean() }),
  z.object({ t: z.literal('roll') }),
  z.object({
    t: z.literal('move'),
    from: z.number().int().min(1).max(25),
    die: z.number().int().min(1).max(6),
    cid: z.number().int(),
  }),
  z.object({ t: z.literal('undo'), cid: z.number().int() }),
  z.object({ t: z.literal('commit') }),
  z.object({ t: z.literal('double') }),
  z.object({ t: z.literal('answer'), take: z.boolean() }),
  z.object({ t: z.literal('resign'), kind: z.enum(['single', 'gammon', 'backgammon']) }),
  z.object({ t: z.literal('resign.answer'), accept: z.boolean() }),
  z.object({ t: z.literal('forfeit') }),
  z.object({ t: z.literal('claim') }),
  z.object({ t: z.literal('ready'), seed }),
  z.object({ t: z.literal('chat'), text: chatText }),
  z.object({ t: z.literal('react'), id: ids(REACTIONS) }),
  z.object({ t: z.literal('prank'), id: ids(PRANKS), target: side }),
] as const;

const requestSchema = z.discriminatedUnion('t', requests);
const noticeSchema = z.discriminatedUnion('t', notices);

export type ClientRequest = z.input<typeof requestSchema>;
export type ClientNotice = z.input<typeof noticeSchema>;
export type ClientMessage = ClientNotice | (ClientRequest & { id: number });

export type ParsedRequest = z.output<typeof requestSchema>;
export type ParsedNotice = z.output<typeof noticeSchema>;

export type Parsed =
  | { kind: 'request'; id: number; body: ParsedRequest }
  | { kind: 'notice'; body: ParsedNotice }
  | { kind: 'invalid'; id: number | null; error: string };

const REQUEST_TYPES = new Set<string>(requests.map((r) => r.shape.t.value));

export function parseMessage(raw: string): Parsed {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { kind: 'invalid', id: null, error: 'Bozuk mesaj' };
  }
  if (typeof data !== 'object' || data === null) return { kind: 'invalid', id: null, error: 'Bozuk mesaj' };
  const { t, id } = data as { t?: unknown; id?: unknown };
  if (typeof t === 'string' && REQUEST_TYPES.has(t)) {
    if (typeof id !== 'number') return { kind: 'invalid', id: null, error: 'İstek numarası yok' };
    const parsed = requestSchema.safeParse(data);
    if (parsed.success) return { kind: 'request', id, body: parsed.data };
    const issue = parsed.error.issues[0];
    // Özel mesajlar Türkçedir; kütüphanenin kendi mesajları kullanıcıya gösterilmez.
    const friendly = issue && /^Takma ad/.test(issue.message) ? issue.message : 'Geçersiz istek';
    return { kind: 'invalid', id, error: friendly };
  }
  const parsed = noticeSchema.safeParse(data);
  if (parsed.success) return { kind: 'notice', body: parsed.data };
  return { kind: 'invalid', id: null, error: 'Geçersiz mesaj' };
}
