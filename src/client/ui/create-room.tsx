import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import type { BotLevel } from '../../bot';
import {
  hasCube,
  type RoomOptions,
  type RoomRules,
  RULESETS,
  rulesetOf,
  TARGETS,
  TURN_SECONDS,
} from '../../shared/options';
import { createRoom } from '../client';
import { Avatar, Button, Dialog, Segmented, Switch } from './kit';
import { savedOptions, saveOptions, useGoToTable } from './play';

const RULE_TEXT: Record<'turkish' | 'international' | 'custom', string> = {
  turkish: 'Türkiye Tavla Birliği turnuva kuralları. Ek olarak kendi evinde vurup kaçmak yasak.',
  international: 'Türk usulünden tek farkı: kendi evinde vurup kaçmak serbest.',
  custom: 'Kuralları aşağıdan tek tek seçtin.',
};

const RULE_SWITCHES: { key: keyof RoomRules; label: string; hint: string }[] = [
  {
    key: 'noHitAndRun',
    label: 'Vur kaç yasak',
    hint: 'Kendi evinde kıran pul, aynı elde kendi pullarının üstüne kaçamaz.',
  },
  { key: 'tripleGame', label: 'Katmerli mars', hint: 'Rakibin pulu evinde ya da kırıkta kaldıysa 3 puan.' },
  {
    key: 'playOpeningDice',
    label: 'Açılış zarı oynanır',
    hint: 'Kapalıysa başlayan oyuncu zarı yeniden atar.',
  },
  { key: 'winnerStarts', label: 'Kazanan başlar', hint: 'Kapalıysa her oyunda yeniden açılış zarı atılır.' },
];

function MatchFields({
  options,
  onChange,
}: {
  options: RoomOptions;
  onChange(patch: Partial<RoomOptions>): void;
}) {
  const ruleset = rulesetOf(options.rules);
  const [open, setOpen] = useState(ruleset === 'custom');
  return (
    <>
      <Segmented
        label="Kaç puana oynanacak?"
        value={options.target}
        options={TARGETS.map((n) => ({ value: n, label: <span className="num">{n}</span> }))}
        onChange={(target) => onChange({ target })}
      />
      <Segmented
        label="Kurallar"
        value={ruleset}
        options={[
          { value: 'turkish', label: 'Türk usulü' },
          { value: 'international', label: 'Uluslararası' },
          ...(ruleset === 'custom' ? [{ value: 'custom' as const, label: 'Özel' }] : []),
        ]}
        onChange={(id) =>
          id !== 'custom' && onChange({ rules: { ...RULESETS[id], cube: options.rules.cube } })
        }
        hint={RULE_TEXT[ruleset]}
      />
      <Switch
        label="Katlama küpü"
        hint={
          options.target === 1
            ? 'Tek oyunluk maçta küp kullanılmaz.'
            : 'Sıran gelince oyunun puanını ikiye katlamayı teklif edersin. Rakibin ya kabul eder ya oyunu bırakır.'
        }
        checked={hasCube(options)}
        disabled={options.target === 1}
        onChange={(cube) => onChange({ rules: { ...options.rules, cube } })}
      />
      <button type="button" className="disclosure" aria-expanded={open} onClick={() => setOpen(!open)}>
        Kuralları tek tek ayarla <ChevronDown size={18} aria-hidden="true" />
      </button>
      {open && (
        <div className="switches">
          {RULE_SWITCHES.map(({ key, label, hint }) => (
            <Switch
              key={key}
              label={label}
              hint={hint}
              checked={options.rules[key]}
              onChange={(on) => onChange({ rules: { ...options.rules, [key]: on } })}
            />
          ))}
        </div>
      )}
      <Segmented
        label="Hamle süresi"
        value={options.turnSeconds}
        options={TURN_SECONDS.map((n) => ({ value: n, label: n === 0 ? 'Süresiz' : `${n} sn` }))}
        onChange={(turnSeconds) => onChange({ turnSeconds })}
      />
    </>
  );
}

export function CreateRoomDialog({ onClose }: { onClose(): void }) {
  const [options, setOptions] = useState(savedOptions);
  const [busy, setBusy] = useState(false);
  const go = useGoToTable();
  const patch = (change: Partial<RoomOptions>) => setOptions((current) => ({ ...current, ...change }));

  const create = async () => {
    setBusy(true);
    saveOptions(options);
    if (await go(() => createRoom(options))) onClose();
    else setBusy(false);
  };

  return (
    <Dialog
      title="Oda kur"
      onClose={onClose}
      footer={
        <Button variant="primary" size="lg" busy={busy} onClick={create}>
          Odayı kur, linki al
        </Button>
      }
    >
      <MatchFields options={options} onChange={patch} />
      <Segmented
        label="Kimler görebilir?"
        value={options.visibility}
        options={[
          { value: 'public', label: 'Lobide herkes' },
          { value: 'private', label: 'Yalnızca linki olan' },
        ]}
        onChange={(visibility) => patch({ visibility })}
      />
      <div className="switches">
        <Switch
          label="Puanlı maç"
          hint="Sonuç skor tablosuna işlenir."
          checked={options.ranked}
          onChange={(ranked) => patch({ ranked })}
        />
        <Switch
          label="İzleyiciler sohbete yazabilsin"
          checked={options.spectatorChat}
          onChange={(spectatorChat) => patch({ spectatorChat })}
        />
      </div>
    </Dialog>
  );
}

const BOT_CHOICES: { level: BotLevel; name: string; text: string }[] = [
  { level: 'easy', name: 'Çırak Temel', text: 'Yeni öğreniyor, açık verir.' },
  { level: 'medium', name: 'Kalfa Nuri', text: 'Kapı tutmayı bilir, affetmez.' },
  { level: 'hard', name: 'Usta Şevket', text: 'İki el ötesini hesaplar. Kolay gelsin.' },
];

export function BotDialog({ onClose }: { onClose(): void }) {
  const [options, setOptions] = useState(() => ({ ...savedOptions(), target: 3 }));
  const [level, setLevel] = useState<BotLevel>('medium');
  const [busy, setBusy] = useState(false);
  const go = useGoToTable();

  const start = async () => {
    setBusy(true);
    const match = { ...options, ranked: false, visibility: 'public' as const };
    if (await go(() => createRoom(match, level))) onClose();
    else setBusy(false);
  };

  return (
    <Dialog
      title="Bota karşı oyna"
      onClose={onClose}
      footer={
        <Button variant="primary" size="lg" busy={busy} onClick={start}>
          Masaya otur
        </Button>
      }
    >
      <fieldset className="bot-choices">
        <legend className="visually-hidden">Rakip</legend>
        {BOT_CHOICES.map((bot) => (
          <label key={bot.level}>
            <input
              type="radio"
              name="bot"
              checked={bot.level === level}
              onChange={() => setLevel(bot.level)}
            />
            <Avatar id="robot" size={44} />
            <span>
              <strong>{bot.name}</strong>
              <small>{bot.text}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <MatchFields options={options} onChange={(change) => setOptions((now) => ({ ...now, ...change }))} />
      <p className="muted">
        Bot maçları sıralamaya girmez, geçmişte tutulmaz. İpucu düğmesi yalnızca burada çalışır.
      </p>
    </Dialog>
  );
}
