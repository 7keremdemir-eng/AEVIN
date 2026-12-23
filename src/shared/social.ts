/** Hazır tepkiler, laflar ve şakalar. Görseller public/emoji/<id>.webp altındadır. */

export const REACTIONS = [
  { id: 'joy', label: 'Kahkaha' },
  { id: 'cool', label: 'Havalı' },
  { id: 'love', label: 'Bayıldım' },
  { id: 'clap', label: 'Alkış' },
  { id: 'fire', label: 'Ateş' },
  { id: 'party', label: 'Kutlama' },
  { id: 'think', label: 'Düşünüyorum' },
  { id: 'shock', label: 'Şok' },
  { id: 'cry', label: 'Ağlıyorum' },
  { id: 'angry', label: 'Kızgın' },
  { id: 'sleep', label: 'Uyudum' },
  { id: 'pray', label: 'Dua' },
  { id: 'eyes', label: 'Gözüm üstünde' },
  { id: 'clown', label: 'Palyaço' },
  { id: 'muscle', label: 'Güç bende' },
  { id: 'skull', label: 'Öldüm' },
] as const;

export type ReactionId = (typeof REACTIONS)[number]['id'];

export const PRANKS = [
  { id: 'tomato', label: 'Domates', text: 'domates fırlattı' },
  { id: 'egg', label: 'Yumurta', text: 'yumurta fırlattı' },
  { id: 'slipper', label: 'Terlik', text: 'terlik fırlattı' },
  { id: 'tea', label: 'Çay', text: 'çay ısmarladı' },
  { id: 'rose', label: 'Gül', text: 'gül verdi' },
  { id: 'nazar', label: 'Nazar', text: 'nazar boncuğu taktı' },
  { id: 'ice', label: 'Buz', text: 'zarlarını dondurdu' },
  { id: 'turtle', label: 'Kaplumbağa', text: 'kaplumbağa yolladı' },
  { id: 'chicken', label: 'Tavuk', text: 'tavuk saldı' },
  { id: 'kiss', label: 'Öpücük', text: 'öpücük yolladı' },
] as const;

export type PrankId = (typeof PRANKS)[number]['id'];

export const PHRASES = [
  {
    group: 'Nezaket',
    items: ['Kolay gelsin!', 'İyi oyunlar', 'Güzel hamle', 'Eline sağlık', 'Helal olsun', 'Rövanş?'],
  },
  {
    group: 'Zar',
    items: [
      'Zar tutuyorsun!',
      'Bu zar hileli abi',
      'Düşeş gel be!',
      'Yine mi hep yek?',
      'Bugün zarın tutmuş',
      'Zarı bilekten mi atıyorsun?',
    ],
  },
  {
    group: 'Laf sok',
    items: [
      'Mars kokusu alıyorum',
      'Tavlayı koltuğunun altına al',
      'Çaylar senden',
      'Şeşi beş görüyorsun galiba',
      'Kapıları kapattım, anahtar bende',
      'Dedem daha hızlı oynardı',
      'Uyudun mu?',
      'Bu eli torunlarıma anlatacağım',
    ],
  },
  {
    group: 'Dert',
    items: ['Ah be…', 'Bana mı denk geldi bu zar', 'Kapı ver, gireyim', 'Bir sonraki oyun görürsün'],
  },
] as const;

export const AVATARS = [
  'lion',
  'wolf',
  'fox',
  'bear',
  'panda',
  'tiger',
  'cat',
  'dog',
  'owl',
  'eagle',
  'rooster',
  'frog',
  'octopus',
  'penguin',
  'monkey',
  'unicorn',
  'dragon',
  'ghost',
  'robot',
  'alien',
  'ninja',
  'detective',
  'tophat',
  'sunglasses',
  'teacup',
  'pepper',
  'lemon',
  'football',
  'crown',
  'nazar',
] as const;

export type AvatarId = (typeof AVATARS)[number];

export const CHAT_MAX = 200;
export const NAME_MIN = 2;
export const NAME_MAX = 16;
