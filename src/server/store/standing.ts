import { ratingChange } from '../../shared/rating';
import type { MatchRecord, UserRecord } from './store';

/** Puanlı maçı iki oyuncunun kaydına işler; puan değişimlerini döndürür. */
export function applyMatch(
  players: [UserRecord, UserRecord],
  { winner, score, target, gammons }: Pick<MatchRecord, 'winner' | 'score' | 'target' | 'gammons'>,
): [number, number] {
  // Yarım kalan maç, oynandığı kadarıyla değerlidir.
  const worth = Math.min(target, Math.max(1, score[winner]));
  const [a, b] = players;
  const change: [number, number] = [
    ratingChange(a, b, worth, winner === 0),
    ratingChange(b, a, worth, winner === 1),
  ];
  for (const side of [0, 1] as const) {
    const user = players[side];
    const won = winner === side;
    user.rating += change[side];
    user.bestRating = Math.max(user.bestRating, user.rating);
    user.experience += worth;
    user.matches++;
    if (won) user.wins++;
    else user.losses++;
    // Pozitif seri galibiyet, negatif seri mağlubiyet serisidir.
    user.streak = won ? Math.max(1, user.streak + 1) : Math.min(-1, user.streak - 1);
    user.bestStreak = Math.max(user.bestStreak, user.streak);
    user.gammonsWon += gammons[side];
    user.gammonsLost += gammons[side === 0 ? 1 : 0];
  }
  return change;
}
