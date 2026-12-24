import type { MoveRules } from './engine';

export type RulesetId = 'turkish' | 'international' | 'custom';

export interface RoomRules extends MoveRules {
  /** Katmerli mars (rakibin pulu evimizde ya da barda kalırsa) 3 puan sayılır. */
  tripleGame: boolean;
  /** Katlama küpü (Crawford kuralıyla birlikte). Kural takımından ayrı açılıp kapanır. */
  cube: boolean;
  /** Açılış zarları oynanır (uluslararası). Kapalıysa başlayan oyuncu zarı baştan atar. */
  playOpeningDice: boolean;
  /** Sonraki oyuna önceki oyunu kazanan başlar. Kapalıysa her oyunda yeniden açılış zarı atılır. */
  winnerStarts: boolean;
}

export interface RoomOptions {
  target: number;
  /** Bir el için saniye; 0 = süresiz. */
  turnSeconds: number;
  visibility: 'public' | 'private';
  ranked: boolean;
  /** İzleyiciler sohbete yazabilir mi? */
  spectatorChat: boolean;
  rules: RoomRules;
}

export const TARGETS = [1, 3, 5, 7, 9, 11] as const;
export const TURN_SECONDS = [0, 30, 45, 60, 90] as const;

export const RULESETS: Record<Exclude<RulesetId, 'custom'>, RoomRules> = {
  /**
   * Türkiye Tavla Birliği'nin turnuva kuralları (turkiyetavla.com/ttb-turnuva-kurallari).
   * Vur-kaç yasağı o metinde yoktur, kahvehane âdetidir.
   */
  turkish: {
    noHitAndRun: true,
    tripleGame: true,
    cube: true,
    playOpeningDice: true,
    winnerStarts: false,
  },
  international: {
    noHitAndRun: false,
    tripleGame: true,
    cube: true,
    playOpeningDice: true,
    winnerStarts: false,
  },
};

export const DEFAULT_OPTIONS: RoomOptions = {
  target: 5,
  turnSeconds: 0,
  visibility: 'public',
  ranked: true,
  spectatorChat: true,
  rules: RULESETS.turkish,
};

const RULE_KEYS = (Object.keys(RULESETS.turkish) as (keyof RoomRules)[]).filter((key) => key !== 'cube');

export function rulesetOf(rules: RoomRules): RulesetId {
  for (const id of ['turkish', 'international'] as const)
    if (RULE_KEYS.every((key) => rules[key] === RULESETS[id][key])) return id;
  return 'custom';
}

export const RULESET_NAMES: Record<RulesetId, string> = {
  turkish: 'Türk usulü',
  international: 'Uluslararası',
  custom: 'Özel kurallar',
};

/** Tek oyunluk maçta küpün katlayacağı bir şey yoktur. */
export const hasCube = ({ rules, target }: Pick<RoomOptions, 'rules' | 'target'>): boolean =>
  rules.cube && target > 1;

/** "5 puanlık maç · Türk usulü · Küplü · 60 sn" */
export function describeOptions(options: RoomOptions): string {
  const parts = [
    options.target === 1 ? 'Tek oyun' : `${options.target} puanlık maç`,
    RULESET_NAMES[rulesetOf(options.rules)],
    ...(hasCube(options) ? ['Küplü'] : []),
    options.turnSeconds > 0 ? `${options.turnSeconds} sn` : 'Süresiz',
  ];
  return parts.join(' · ');
}
