/**
 * FIBS (First Internet Backgammon Server) puanlaması: tavlanın ELO'su.
 * Şansın payı büyük olduğundan maç uzadıkça güçlü oyuncunun kazanma beklentisi
 * ve oynanan puan artar. Yeni oyuncuların puanı daha hızlı oturur.
 */
export const START_RATING = 1500;

export function winProbability(own: number, rival: number, target: number): number {
  return 1 / (1 + 10 ** ((-(own - rival) * Math.sqrt(target)) / 2000));
}

const volatility = (experience: number): number => Math.max(1, 5 - experience / 100);

export function ratingChange(
  own: { rating: number; experience: number },
  rival: { rating: number },
  target: number,
  won: boolean,
): number {
  const p = winProbability(own.rating, rival.rating, target);
  const gain = 4 * volatility(own.experience) * Math.sqrt(target) * ((won ? 1 : 0) - p);
  return Math.round(gain * 10) / 10;
}

export interface Rank {
  name: string;
  min: number;
}

export const RANKS: readonly Rank[] = [
  { name: 'Çırak', min: 0 },
  { name: 'Kalfa', min: 1480 },
  { name: 'Usta', min: 1560 },
  { name: 'Üstat', min: 1660 },
  { name: 'Pir', min: 1780 },
  { name: 'Efsane', min: 1920 },
];

/** İlk 3 puanlı maç bitene kadar unvan verilmez. */
export const PLACEMENT_MATCHES = 3;

export function rankOf(rating: number, matches: number): string {
  if (matches < PLACEMENT_MATCHES) return 'Yeni';
  let name = RANKS[0]!.name;
  for (const rank of RANKS) if (rating >= rank.min) name = rank.name;
  return name;
}
