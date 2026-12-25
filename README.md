# Tavla

Arkadaşlarınla tarayıcıda canlı oynanan tavla. Oda kur, linki gönder; arkadaşın dokunduğu an masadasınız. Üyelik de indirme de yok.

![Tavla masası](public/og.jpg)

## Neler var

- **Oda ve link:** Lobide oda kurulur, link WhatsApp'tan ya da karekodla gönderilir. Oda herkese ya da yalnızca linki olana açık olur.
- **Canlı oyunlar:** Süren maçlar lobide tahtasıyla görünür. İsteyen girip izler, yazar, şaka yapar.
- **Gerçekçi tahta:** 3B masa, fizikle yuvarlanan zarlar, yedi tahta. Eski telefonlar için sade 2B görünüm.
- **Takım tahtaları:** Beşiktaş, Galatasaray ve Fenerbahçe renklerinde. Herkes kendi ekranındaki tahtayı seçer, rakibininkini değiştirmez.
- **Kurallar:** Türk usulü ([Türkiye Tavla Birliği turnuva kuralları](https://turkiyetavla.com/ttb-turnuva-kurallari), ek olarak vur-kaç yasağı) ya da uluslararası. 1'den 11 puana kadar maç, istenirse hamle süresi. Altı kapı da kapalıyken kırık pulu olana boşuna zar attırılmaz, sıra geçer.
- **Katlama küpü:** Sırası gelen oyunu iki kat puana çıkarmayı teklif eder; rakip ya kabul eder ya oyunu bırakır. İstenmezse oda kurarken kapatılır.
- **Otomatikler:** Oto zar, oto toplama, tek seçenekli eli kendiliğinden oynama.
- **Puan sistemi:** Genel, aylık ve haftalık skor tablosu, oyuncu profili, maç tekrarı.
- **Muhabbet:** Sohbet, emoji, hazır laflar ve on şaka: domates, terlik, çay, nazar…
- **Kopma:** Sayfa kapansa da maç durur, dönen kaldığı yerden sürdürür. Yarım kalan maçı önde olan kazanır.
- **Zar raporu:** Zarlar maçtan önce kilitlenen bir sayıdan üretilir; maç bitince herkes kendi tarayıcısında doğrulayabilir.
- **Bot:** Kimse yoksa üç seviyede rakip ve ipucu düğmesi. İsteyen robota karşı torpil açar: zarlar ondan yana gelir, masada "Torpilli" yazar. Bot maçları sıralamaya girmez, geçmişte tutulmaz.

## Oyna

**https://7keremdemir-eng.github.io/AEVIN/**

Adresi aç, takma ad seç, oda kur, linki gönder. Bu adres GitHub Pages'te ücretsiz durur ve ana dala her gönderimde kendiliğinden güncellenir.

İlk kurulum bir kez yapılır: depo herkese açık olmalı, **Settings → Pages → Source** da **GitHub Actions** seçilmeli.

### Sunucu olmadan nasıl çalışıyor

GitHub Pages yalnızca dosya sunar. Oyunu o an sayfası açık olanlardan birinin tarayıcısı yürütür, diğerleri ücretsiz ve herkese açık MQTT aktarıcıları üstünden ona bağlanır. Yürüten çıkarsa bir başkası masaları birkaç saniyede kaldığı yerden devralır. Skor tablosu herkesin tarayıcısında saklanır ve karşılaştıkça birleşir.

Bilinmesi gerekenler:

- Herkes aynı kıraathaneyi görür: adresi bilen lobiye girebilir.
- Mesajlar şifreli gider, ama anahtar sitenin kendisindedir. Sohbete gizli bir şey yazma.
- Oyunu yürüten tarayıcının sahibi isterse hile yapabilir; arkadaş arası oyun için düşünüldü.
- Aktarıcılar (HiveMQ, shiftr.io, EMQX) ücretsizdir ve garanti vermez. Üçü birden kullanılır, birinin çalışması yeter. Durumları `npx tsx tools/relays.ts` ile görülür.

## Kendi sunucunda çalıştır

Hile yapılamayan, kaydı tek yerde duran sürüm için [Node.js](https://nodejs.org) 22.13 ya da üstü yeterli:

```bash
npm install
npm run build
npm start
```

`http://localhost:3000` adresini aç. Aynı Wi-Fi'daki telefonlar `http://BİLGİSAYARIN-IP-ADRESİ:3000` ile girer. Hesaplar ve puanlar `data/tavla.db` dosyasında durur.

Aynı sunucu Cloudflare'in ücretsiz planında da çalışacak şekilde hazırlandı (`wrangler.jsonc`): [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages → Create → Import a repository**, build command `npm run build`, deploy command `npx wrangler deploy`.

## Geliştirme

| Komut                 | Ne yapar                                        |
| --------------------- | ----------------------------------------------- |
| `npm run dev`         | Geliştirme sunucusu, `http://localhost:3000`    |
| `npm run check`       | Biçim, tip denetimi ve birim testleri           |
| `npm run e2e`         | Gerçek tarayıcıda uçtan uca testler             |
| `npm run build:pages` | GitHub Pages sürümünü `dist/pages` içine derler |

`src/shared` oyun kurallarını, `src/server` oda ve lobi sunucusunu, `src/client` arayüzü, `src/bot` botu içerir. Aynı sunucu çekirdeği Node'da, Cloudflare'de ve Pages sürümünde tarayıcının içinde (`src/client/salon`) çalışır.

## Kullanılan işler

Emojiler: [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) (Microsoft, MIT). Yazı tipi: [Archivo](https://github.com/Omnibus-Type/Archivo) (SIL OFL 1.1). 3B çizim: [three.js](https://threejs.org) (MIT).
