import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

export type Dice = [number, number];

/**
 * Kanıtlanabilir adil zar.
 *
 * Oyun başlamadan sunucu gizli bir tohum üretir ve yalnızca SHA-256 özetini
 * (taahhüt) yayınlar. Her iki oyuncunun tarayıcısı da kendi tohumunu ekler.
 * k. atış = HMAC-SHA256(sunucuTohumu, "oyuncu1:oyuncu2:k"). Oyun bitince tohum
 * açıklanır; herkes bütün zarları tarayıcısında yeniden hesaplayıp doğrular.
 */
export const commitment = (serverSeed: string): string => bytesToHex(sha256(hexToBytes(serverSeed)));

export function diceAt(serverSeed: string, clientSeed: string, index: number): Dice {
  const key = hexToBytes(serverSeed);
  const values: number[] = [];
  for (let block = 0; values.length < 2; block++) {
    const suffix = block === 0 ? '' : `:${block}`;
    const digest = hmac(sha256, key, utf8ToBytes(`${clientSeed}:${index}${suffix}`));
    for (const byte of digest) {
      // 252 = 6 × 42: üstünü atmak her yüze eşit olasılık verir.
      if (byte < 252 && values.length < 2) values.push((byte % 6) + 1);
    }
  }
  return [values[0]!, values[1]!];
}

export const diceToLeft = ([a, b]: Dice): number[] => (a === b ? [a, a, a, a] : a > b ? [a, b] : [b, a]);

const NAMES: Record<string, string> = {
  '1-1': 'Hep yek',
  '2-1': 'İki bir',
  '2-2': 'Dubara',
  '3-1': 'Se yek',
  '3-2': 'Seba-i dü',
  '3-3': 'Düse',
  '4-1': 'Cihar-ı yek',
  '4-2': 'Cihar-ı dü',
  '4-3': 'Cihar-ı se',
  '4-4': 'Dört cihar',
  '5-1': 'Penc-ü yek',
  '5-2': 'Penc-i dü',
  '5-3': 'Penc-ü se',
  '5-4': 'Penc-ü cihar',
  '5-5': 'Dübeş',
  '6-1': 'Şeş-i yek',
  '6-2': 'Şeş-i dü',
  '6-3': 'Şeş-ü se',
  '6-4': 'Şeş-ü cihar',
  '6-5': 'Şeş beş',
  '6-6': 'Düşeş',
};

/** Zarın kıraathanedeki adı: 6-5 → "Şeş beş". */
export function diceName([a, b]: Dice): string {
  const key = a >= b ? `${a}-${b}` : `${b}-${a}`;
  return NAMES[key] ?? key;
}

export const ALL_DICE_NAMES: ReadonlyArray<{ dice: Dice; name: string }> = Object.entries(NAMES).map(
  ([key, name]) => ({ dice: key.split('-').map(Number) as Dice, name }),
);
