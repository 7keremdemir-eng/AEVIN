import type { BotLevel } from '../../bot';
import type { PublicUser } from '../../shared/protocol';

/** Kıraathanenin müdavimleri. */
export const BOTS: Record<BotLevel, PublicUser> = {
  easy: { id: 'bot:easy', name: 'Çırak Temel', avatar: 'robot', rating: 1350, matches: 99, bot: 'easy' },
  medium: { id: 'bot:medium', name: 'Kalfa Nuri', avatar: 'robot', rating: 1580, matches: 99, bot: 'medium' },
  hard: { id: 'bot:hard', name: 'Usta Şevket', avatar: 'robot', rating: 1800, matches: 99, bot: 'hard' },
};

export const isBotId = (id: string): boolean => id.startsWith('bot:');

/** Botların ara sıra ettiği laflar; oyuncu sohbeti kapatırsa görünmez. */
export const BOT_LINES = {
  start: ['Kolay gelsin evlat.', 'Çaylar gelsin, başlıyoruz.', 'Hadi bakalım, rast gele.'],
  double: ['Düşeş! Bugün elim sıcak.', 'Zar gelince oluyor bu işler.', 'Çift geldi, keyfim yerinde.'],
  hit: ['Kusura bakma, açık bırakmışsın.', 'Orası boş kalmaz ki.', 'Al bakalım bara.'],
  gotHit: ['Ayıp oluyor ama…', 'Vur bakalım, sıra bana da gelir.', 'Olsun, girerim ben oradan.'],
  refuse: ['Yok öyle kaçmak, mars kokusu alıyorum!', 'Olmaz evlat, oyuna devam.'],
  offer: ['Katlıyorum, var mısın?', 'Küpü önüne koydum evlat.', 'Cesaretin varsa kabul et.'],
  take: ['Kabul! Küp artık bende.', 'Korkan tavla oynamaz, kabul.', 'Ver bakalım şu küpü.'],
  drop: ['Bu oyun senin olsun.', 'Zararın neresinden dönülse kâr.', 'Yok, bu kadarına girmem.'],
  win: ['Eline sağlık, güzel oyundu.', 'Tavlayı koltuğunun altına al.', 'Bir çay içersin artık.'],
  lose: ['Helal olsun, ustalaşmışsın.', 'Zar tutuyordun bugün.', 'Rövanş isterim!'],
} as const;
