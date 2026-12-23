# Tavla

Arkadaşlarınla tarayıcıda canlı oynanan tavla. Oda kur, linki gönder; arkadaşın dokunduğu an masadasınız. Üyelik de indirme de yok.

![Tavla masası](public/og.jpg)

## Neler var

- **Oda ve link:** Lobide oda kurulur, link WhatsApp'tan ya da karekodla gönderilir. Oda herkese ya da yalnızca linki olana açık olur.
- **Canlı oyunlar:** Süren maçlar lobide tahtasıyla görünür. İsteyen girip izler, yazar, şaka yapar.
- **Gerçekçi tahta:** 3B masa, fizikle yuvarlanan zarlar, dört tema. Eski telefonlar için sade 2B görünüm.
- **Kurallar:** Türk usulü ya da uluslararası (katlama küpü, katmerli mars). 1'den 11 puana kadar maç, istenirse hamle süresi.
- **Otomatikler:** Oto zar, oto toplama, tek seçenekli eli kendiliğinden oynama.
- **Puan sistemi:** Genel, aylık ve haftalık skor tablosu, oyuncu profili, maç tekrarı.
- **Muhabbet:** Sohbet, emoji, hazır laflar ve on şaka: domates, terlik, çay, nazar…
- **Kopma:** Sayfa kapansa da maç durur, dönen kaldığı yerden sürdürür.
- **Zar raporu:** Zarlar maçtan önce kilitlenen bir sayıdan üretilir; maç bitince herkes kendi tarayıcısında doğrulayabilir.
- **Bot:** Kimse yoksa üç seviyede rakip ve ipucu düğmesi.

## Kendi bilgisayarında oyna

[Node.js](https://nodejs.org) 22.13 ya da üstü yeterli.

```bash
npm install
npm run build
npm start
```

`http://localhost:3000` adresini aç. Aynı Wi-Fi'daki telefonlar `http://BİLGİSAYARIN-IP-ADRESİ:3000` ile girer. Hesaplar ve puanlar `data/tavla.db` dosyasında durur.

## GitHub'dan geçici link ver

GitHub'ın ücretsiz Codespaces hakkı oyunu GitHub'ın bilgisayarında çalıştırır, ek hesap gerekmez.

1. [Codespace'i aç](https://codespaces.new/7keremdemir-eng/Project-gibi-Project) ve **Create codespace**'e bas. Link açılmazsa depo sayfasında **Code → Codespaces**.
2. Kurulum bitince oyun kendiliğinden başlar. Alttaki **Ports** sekmesinde 3000 satırına sağ tıkla, **Port Visibility → Public** seç.
3. Aynı satırdaki adresi kopyala, aç, oda kur ve oda linkini gönder.

Link yalnızca Codespace açıkken çalışır. 30 dakika dokunulmazsa kapanır; bu süre [ayarlardan](https://github.com/settings/codespaces) 4 saate kadar uzar. Yeniden açınca hesaplar ve maçlar durur, ama port tekrar **Public** yapılmalıdır. Kişisel hesaplara ayda 120 çekirdek-saat ücretsizdir ([ayrıntı](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces)).

## Kalıcı adresle ücretsiz yayınla

Uygulama Cloudflare'in **ücretsiz planına** göre hazırlandı; ayar `wrangler.jsonc` dosyasında.

1. [dash.cloudflare.com](https://dash.cloudflare.com) üzerinde ücretsiz hesap aç. Ücretli plan önerilirse geç.
2. **Workers & Pages → Create → Import a repository** ile bu depoyu seç.
3. Proje adı `tavla` kalsın. Build command: `npm run build`, deploy command: `npx wrangler deploy`.
4. Kurulum bitince verilen `…workers.dev` adresini arkadaşlarına gönder.

Ücretsiz planda günde 100.000 istek ve 13.000 GB-sn çalışma süresi var. Sınır aşılırsa işlemler hata verir, sayaç her gece 00:00'da (UTC) sıfırlanır ([ücretler](https://developers.cloudflare.com/durable-objects/platform/pricing/), [sınırlar](https://developers.cloudflare.com/durable-objects/platform/limits/)).

## Geliştirme

| Komut           | Ne yapar                                     |
| --------------- | -------------------------------------------- |
| `npm run dev`   | Geliştirme sunucusu, `http://localhost:3000` |
| `npm run check` | Biçim, tip denetimi ve birim testleri        |
| `npm run e2e`   | Gerçek tarayıcıda uçtan uca testler          |

`src/shared` oyun kurallarını, `src/server` oda ve lobi sunucusunu, `src/client` arayüzü, `src/bot` botu içerir. Aynı sunucu çekirdeği hem Node'da hem Cloudflare'de çalışır.

## Kullanılan işler

Emojiler: [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) (Microsoft, MIT). Yazı tipi: [Archivo](https://github.com/Omnibus-Type/Archivo) (SIL OFL 1.1). 3B çizim: [three.js](https://threejs.org) (MIT).
