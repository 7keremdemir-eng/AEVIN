import { ALL_DICE_NAMES } from '../../shared/engine';
import { DieFace } from '../game/panel';
import { useTitle } from '../ui/hooks';
import { MiniBoard } from '../ui/mini-board';

export default function RulesPage() {
  useTitle('Tavla kuralları · Tavla');
  return (
    <main className="page rules">
      <h1>Tavla nasıl oynanır?</h1>
      <figure>
        <MiniBoard board={null} />
        <figcaption>
          Başlangıç dizilişi. Pulların saat yönünün tersine dolanıp sağ alttaki evine gelir.
        </figcaption>
      </figure>

      <article>
        <section>
          <h2>Amaç</h2>
          <p>
            On beş pulunu kendi evine (son altı haneye) getirip rakipten önce toplamak. Alttaki oyuncunun evi
            sağ alttaki altı hanedir; rakibin evi tam karşısındadır.
          </p>
        </section>

        <section>
          <h2>Hamle</h2>
          <ul>
            <li>İki zar atılır, her zar ayrı bir hamledir. Aynı pulu iki kez de oynayabilirsin.</li>
            <li>Çift gelirse aynı sayıyı dört kez oynarsın.</li>
            <li>Rakibin iki ya da daha çok pulunun durduğu hane kapıdır, oraya konamazsın.</li>
            <li>
              Oynayabiliyorsan iki zarı da oynamak zorundasın. Yalnızca biri oynanabiliyorsa büyük olan
              oynanır. Hiçbiri olmuyorsa el geçer: <strong>gele</strong>.
            </li>
          </ul>
        </section>

        <section>
          <h2>Kırmak</h2>
          <p>
            Hanede tek duran pul açıktır. Rakip üstüne gelirse pul kırılır ve ortadaki çıtaya konur. Kırık
            pulun varken başka pul oynayamazsın; önce onu rakibin evinden içeri sokman gerekir. Rakip evindeki
            altı kapıyı da kapatmışsa boşuna zar atmazsın: bir kapı açılana kadar sıra hep ona geçer.
          </p>
        </section>

        <section>
          <h2>Toplamak</h2>
          <p>
            Bütün pulların evine girince toplamaya başlarsın. Zar hangi haneyi gösteriyorsa oradan bir pul
            alınır. O hane boşsa ve daha geride pulun yoksa en arkadaki pul toplanır. Toplarken pulun
            kırılırsa, o pul yeniden eve gelene kadar toplama durur.
          </p>
        </section>

        <section>
          <h2>Mars</h2>
          <p>
            Rakip hiç pul toplayamadan oyunu bitirirsen <strong>mars</strong> olur ve oyun iki puan sayılır.
          </p>
        </section>

        <section>
          <h2>Katlama küpü</h2>
          <p>
            Küp oyunun kaç puan olduğunu gösterir. Ortada 64 yazarak durur; bu, oyunun daha katlanmadığı
            anlamına gelir.
          </p>
          <ul>
            <li>
              Sıran gelince zar atmadan <strong>Katla</strong>’ya basarsan oyunu iki kat puana çıkarmayı
              teklif edersin. İlk el oynanmadan katlanmaz.
            </li>
            <li>
              Rakibin kabul ederse oyun iki kat puanla sürer ve küp ona geçer. Bir dahaki sefere yalnızca o
              katlayabilir.
            </li>
            <li>Rakibin bırakırsa oyunu katlanmadan önceki puanla sen kazanırsın.</li>
            <li>Oyun bitince puan küple çarpılır: küp 2 iken mars 4 puandır.</li>
            <li>
              Birinin maçı kazanmasına tek puan kalınca sıradaki oyun küpsüz oynanır, sonrakilerde küp geri
              gelir. Buna Crawford kuralı denir.
            </li>
          </ul>
          <p className="muted">
            Kabaca: dört oyunun üçünü alacak kadar öndeysen katla, dörtte birini alabileceksen kabul et. Küp
            istemiyorsan odayı kurarken kapatabilirsin.
          </p>
        </section>

        <section>
          <h2>Maç</h2>
          <p>
            Maçı, odayı kurarken seçilen puana ilk ulaşan kazanır; o puana varılana kadar yeni oyun başlar.
            Maç yarım kalırsa önde olan kazanır. Masadan kalkanın oynadığı yarım oyun rakibine yazılır,
            eşitlikte kalkan kaybeder.
          </p>
        </section>

        <section>
          <h2>Türk usulü ile uluslararası arasındaki farklar</h2>
          <div className="table-scroll">
            <table className="compare">
              <thead>
                <tr>
                  <td />
                  <th scope="col">Türk usulü</th>
                  <th scope="col">Uluslararası</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Vur kaç</th>
                  <td>
                    Kendi evinde kıran pul, aynı elde kendi pullarının üstüne kaçamaz. Açıkta kaldıkça
                    ilerler, bir pul daha kırabilir.
                  </td>
                  <td>Serbest.</td>
                </tr>
                <tr>
                  <th scope="row">Katmerli mars</th>
                  <td>Yok, mars en fazla 2 puan.</td>
                  <td>Rakibin pulu evinde ya da kırıkta kaldıysa 3 puan.</td>
                </tr>
                <tr>
                  <th scope="row">İlk el</th>
                  <td>Büyük atan başlar, zarını yeniden atar.</td>
                  <td>Büyük atan, açılıştaki iki zarı oynar.</td>
                </tr>
                <tr>
                  <th scope="row">Sonraki oyun</th>
                  <td>Kazanan başlar.</td>
                  <td>Yeniden açılış zarı atılır.</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="muted">Oda kurarken bu kuralları tek tek de değiştirebilirsin.</p>
        </section>

        <section>
          <h2>Zarların adı</h2>
          <ul className="dice-names">
            {ALL_DICE_NAMES.map(({ dice, name }) => (
              <li key={name}>
                <span>
                  <DieFace value={dice[0]} size={26} />
                  <DieFace value={dice[1]} size={26} />
                </span>
                {name}
              </li>
            ))}
          </ul>
        </section>
      </article>
    </main>
  );
}
