import { type FormEvent, useEffect, useState } from 'react';
import type { AutoPrefs, Me } from '../../shared/protocol';
import { type AvatarId, NAME_MAX, NAME_MIN } from '../../shared/social';
import { asset } from '../base';
import { THEMES } from '../board/themes';
import { createDeviceCode, logout, updateProfile } from '../client';
import { table } from '../game/table';
import { sound } from '../sound/sound';
import { messageOf, toast, useApp } from '../state/app';
import { type Settings, setSettings, useSettings } from '../state/settings';
import { AvatarPicker } from './identity';
import { Button, Dialog, Range, Segmented, Switch, Tabs } from './kit';

type Tab = 'board' | 'game' | 'sound' | 'account';

export default function SettingsDialog({ onClose }: { onClose(): void }) {
  const [tab, setTab] = useState<Tab>('board');
  const me = useApp((s) => s.me);
  return (
    <Dialog title="Ayarlar" onClose={onClose} wide>
      <Tabs<Tab>
        label="Ayar grupları"
        value={tab}
        options={[
          { value: 'board', label: 'Tahta' },
          { value: 'game', label: 'Oyun' },
          { value: 'sound', label: 'Ses ve sohbet' },
          { value: 'account', label: 'Hesap' },
        ]}
        onChange={setTab}
      />
      <div className="settings-page">
        {tab === 'board' && <BoardSettings />}
        {tab === 'game' && <GameSettings />}
        {tab === 'sound' && <SoundSettings />}
        {tab === 'account' && (me ? <Account me={me} /> : <p className="empty">Henüz takma ad seçmedin.</p>)}
      </div>
    </Dialog>
  );
}

const BOARDS = [
  { legend: 'Tahta', themes: THEMES.filter((theme) => !theme.team) },
  { legend: 'Takım tahtası', themes: THEMES.filter((theme) => theme.team) },
];

function BoardSettings() {
  const { theme, view, quality, flipped } = useSettings();
  return (
    <>
      {BOARDS.map(({ legend, themes }) => (
        <fieldset key={legend} className="themes">
          <legend>{legend}</legend>
          {themes.map(({ id, name }) => (
            <label key={id}>
              <input
                type="radio"
                name="theme"
                checked={id === theme}
                onChange={() => setSettings({ theme: id })}
              />
              <img src={asset(`themes/${id}.webp`)} alt="" width={400} height={250} loading="lazy" />
              <span>{name}</span>
            </label>
          ))}
        </fieldset>
      ))}
      <Segmented<Settings['view']>
        label="Görünüm"
        value={view}
        options={[
          { value: '3d', label: 'Gerçekçi 3B' },
          { value: '2d', label: 'Sade 2B' },
        ]}
        onChange={(next) => setSettings({ view: next })}
        hint="Eski telefonlarda sade görünüm daha akıcıdır, pili de az yorar."
      />
      {view === '3d' && (
        <Segmented<Settings['quality']>
          label="Görüntü kalitesi"
          value={quality}
          options={[
            { value: 'auto', label: 'Otomatik' },
            { value: 'high', label: 'Yüksek' },
            { value: 'low', label: 'Hafif' },
          ]}
          onChange={(next) => setSettings({ quality: next })}
        />
      )}
      <Segmented
        label="Pulların toplandığı taraf"
        value={flipped ? 'left' : 'right'}
        options={[
          { value: 'right', label: 'Sağ' },
          { value: 'left', label: 'Sol' },
        ]}
        onChange={(side) => setSettings({ flipped: side === 'left' })}
      />
    </>
  );
}

const AUTO_SWITCHES: { key: keyof AutoPrefs; label: string; hint: string }[] = [
  {
    key: 'roll',
    label: 'Oto zar',
    hint: 'Sıra sana gelince zar kendiliğinden atılır. Öndeyken katlayabilecek kadar beklenir.',
  },
  {
    key: 'bearOff',
    label: 'Oto toplama',
    hint: 'Pulların eve girip rakiple temas kalmayınca en az elde bitecek şekilde toplanır. Hız aynıysa en çok pul alan hamle oynanır.',
  },
  {
    key: 'forced',
    label: 'Zorunlu hamleyi oyna',
    hint: 'Oynanabilecek tek bir el varsa beklemeden oynanır.',
  },
  {
    key: 'done',
    label: 'Eli kendiliğinden bitir',
    hint: 'Zarlar bitince kısa bir geri sayımla sıra geçer; geri alırsan durur.',
  },
];

function GameSettings() {
  const { auto, hints, oneTap } = useSettings();
  return (
    <>
      <div className="switches">
        {AUTO_SWITCHES.map(({ key, label, hint }) => (
          <Switch
            key={key}
            label={label}
            hint={hint}
            checked={auto[key]}
            onChange={(on) => table.setAuto({ [key]: on })}
          />
        ))}
      </div>
      <div className="switches">
        <Switch
          label="Oynanabilir pulları göster"
          checked={hints}
          onChange={(on) => {
            setSettings({ hints: on });
            table.settingsChanged();
          }}
        />
        <Switch
          label="Tek dokunuşla oyna"
          hint="Pulun gidebileceği tek yer varsa dokunman yeter."
          checked={oneTap}
          onChange={(on) => setSettings({ oneTap: on })}
        />
      </div>
      <p className="muted small">
        Klavye: <kbd>Boşluk</kbd> zar at ya da eli bitir, <kbd>Z</kbd> geri al, <kbd>H</kbd> ipucu (bota
        karşı).
      </p>
    </>
  );
}

function SoundSettings() {
  const { sound: on, volume, voice, haptics, fx, bubbles } = useSettings();
  return (
    <>
      <div className="switches">
        <Switch label="Sesler" checked={on} onChange={(next) => setSettings({ sound: next })} />
        <div className="volume">
          <label htmlFor="volume">Ses düzeyi</label>
          <Range
            id="volume"
            max={1}
            step={0.05}
            value={volume}
            disabled={!on}
            onChange={(next) => setSettings({ volume: next })}
            onPointerUp={() => sound.play('dice', 9)}
          />
        </div>
        <Switch
          label="Zar adını söyle"
          hint="“Şeş beş”, “dubara”… Cihazında Türkçe ses varsa duyulur."
          checked={voice}
          disabled={!on}
          onChange={(next) => setSettings({ voice: next })}
        />
        {'vibrate' in navigator && (
          <Switch label="Titreşim" checked={haptics} onChange={(next) => setSettings({ haptics: next })} />
        )}
      </div>
      <div className="switches">
        <Switch
          label="Şakalar ve emojiler"
          hint="Kapatırsan domates de gelmez, gül de."
          checked={fx}
          onChange={(next) => setSettings({ fx: next })}
        />
        <Switch
          label="Konuşma balonları"
          hint="Mesajlar oyuncunun yanında da görünür."
          checked={bubbles}
          onChange={(next) => setSettings({ bubbles: next })}
        />
      </div>
    </>
  );
}

function Account({ me }: { me: Me }) {
  const [name, setName] = useState(me.name);
  const [avatar, setAvatar] = useState(me.avatar as AvatarId);
  const [busy, setBusy] = useState(false);
  const changed = name.trim() !== me.name || avatar !== me.avatar;
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await updateProfile(name.trim(), avatar);
      toast('Profilin güncellendi');
    } catch (error) {
      toast(messageOf(error), 'error');
    }
    setBusy(false);
  };
  return (
    <>
      <form className="identity-form" onSubmit={save}>
        <label className="field">
          <span>Takma ad</span>
          <input
            className="input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            minLength={NAME_MIN}
            maxLength={NAME_MAX}
            autoComplete="nickname"
            spellCheck={false}
          />
        </label>
        <AvatarPicker value={avatar} onChange={setAvatar} />
        <Button
          type="submit"
          variant="primary"
          busy={busy}
          disabled={!changed || name.trim().length < NAME_MIN}
        >
          Kaydet
        </Button>
      </form>
      <DeviceLink />
      <Logout />
    </>
  );
}

/** Şifre olmadığı için hesap, kısa ömürlü bir kodla ikinci cihaza taşınır. */
function DeviceLink() {
  const [link, setLink] = useState<{ code: string; expiresAt: number } | null>(null);
  useEffect(() => {
    if (!link) return;
    const timer = setTimeout(() => setLink(null), Math.max(0, link.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [link]);
  const create = async () => {
    try {
      setLink(await createDeviceCode());
    } catch (error) {
      toast(messageOf(error), 'error');
    }
  };
  return (
    <section className="account-row">
      <div>
        <strong>Başka cihazda devam et</strong>
        <p className="muted small">
          {link
            ? 'Öbür cihazda “Takma ad seç”e basıp “Zaten hesabım var” de ve bu kodu yaz. Kod 10 dakika geçerli.'
            : 'Puanın ve geçmişin telefonuna ya da bilgisayarına da gelsin.'}
        </p>
      </div>
      {link ? (
        <output className="device-code num">{link.code.replace(/(\d{4})(\d{4})/, '$1 $2')}</output>
      ) : (
        <Button onClick={create}>Kod al</Button>
      )}
    </section>
  );
}

function Logout() {
  const [sure, setSure] = useState(false);
  const leave = async () => {
    try {
      await logout();
      location.assign(import.meta.env.BASE_URL);
    } catch (error) {
      toast(messageOf(error), 'error');
    }
  };
  return (
    <section className="account-row">
      <div>
        <strong>Bu cihazdan çık</strong>
        <p className="muted small">
          {sure
            ? 'Şifre olmadığından, başka cihaza geçmediysen bu hesaba bir daha giremezsin. Emin misin?'
            : 'Hesabın bu tarayıcıdan silinir.'}
        </p>
      </div>
      <Button variant="danger" onClick={() => (sure ? void leave() : setSure(true))}>
        {sure ? 'Evet, çık' : 'Çıkış yap'}
      </Button>
    </section>
  );
}
