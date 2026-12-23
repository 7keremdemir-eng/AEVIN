import { type FormEvent, useState } from 'react';
import { create } from 'zustand';
import { AVATARS, type AvatarId, NAME_MAX, NAME_MIN } from '../../shared/social';
import { linkDevice, register, savedToken } from '../client';
import { messageOf, useApp } from '../state/app';
import { Avatar, Button, Dialog } from './kit';

const useGate = create<{ settle: ((ok: boolean) => void) | null }>(() => ({ settle: null }));

/** Sunucu karşılayınca biter; bizi tanıyıp tanımadığı ancak o zaman belli olur. */
function greeting(): Promise<void> {
  return new Promise((resolve) => {
    if (useApp.getState().greeted) {
      resolve();
      return;
    }
    const stop = useApp.subscribe(({ greeted }) => {
      if (!greeted) return;
      stop();
      resolve();
    });
  });
}

/** Takma adı olmayan ziyaretçiye önce ad sorar; vazgeçerse `false` döner. */
export async function ensureMe(): Promise<boolean> {
  // Anahtarı olan zaten bir ad seçmiştir: bağlanmadan bastıysa yeniden sorma, bekle.
  if (savedToken()) await greeting();
  if (useApp.getState().me) return true;
  return new Promise((resolve) => {
    useGate.getState().settle?.(false);
    useGate.setState({ settle: resolve });
  });
}

const closeGate = (ok: boolean) => {
  useGate.getState().settle?.(ok);
  useGate.setState({ settle: null });
};

export function AvatarPicker({ value, onChange }: { value: AvatarId; onChange(id: AvatarId): void }) {
  return (
    <fieldset className="avatar-picker">
      <legend className="visually-hidden">Avatar</legend>
      {AVATARS.map((id) => (
        <label key={id}>
          <input
            type="radio"
            name="avatar"
            checked={id === value}
            onChange={() => onChange(id)}
            aria-label={id}
          />
          <Avatar id={id} size={46} />
        </label>
      ))}
    </fieldset>
  );
}

const randomAvatar = (): AvatarId => AVATARS[Math.floor(Math.random() * AVATARS.length)]!;

/** Takma ad ve avatar formu: hem ilk girişte hem davet kartında kullanılır. */
export function IdentityForm({ action, onDone }: { action: string; onDone(): void }) {
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState<AvatarId>(randomAvatar);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (name.trim().length < NAME_MIN) {
      setError(`Takma ad en az ${NAME_MIN} harf olmalı.`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await register(name.trim(), avatar);
      onDone();
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };

  return (
    <form className="identity-form" onSubmit={submit}>
      <label className="field">
        <span>Takma adın</span>
        <input
          className="input"
          name="nickname"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={NAME_MAX}
          autoComplete="nickname"
          autoCapitalize="words"
          spellCheck={false}
          enterKeyHint="go"
          aria-invalid={error !== ''}
          aria-describedby="identity-error"
        />
        <small id="identity-error" role="alert" data-error={error !== ''}>
          {error || 'Üyelik ve şifre yok. Bu cihaz seni hatırlar.'}
        </small>
      </label>
      <AvatarPicker value={avatar} onChange={setAvatar} />
      <Button type="submit" variant="primary" size="lg" block busy={busy}>
        {action}
      </Button>
    </form>
  );
}

function LinkForm({ onDone }: { onDone(): void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await linkDevice(code);
      onDone();
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };
  return (
    <form className="identity-form" onSubmit={submit}>
      <label className="field">
        <span>8 haneli kod</span>
        <input
          className="input num code-input"
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 8))}
          inputMode="numeric"
          autoComplete="one-time-code"
          aria-invalid={error !== ''}
        />
        <small role="alert" data-error={error !== ''}>
          {error || 'Hesabının açık olduğu cihazda Ayarlar → Başka cihazda devam et.'}
        </small>
      </label>
      <Button type="submit" variant="primary" size="lg" block busy={busy} disabled={code.length !== 8}>
        Hesabıma geç
      </Button>
    </form>
  );
}

export function IdentityDialog() {
  const settle = useGate((s) => s.settle);
  const [linking, setLinking] = useState(false);
  if (!settle) return null;
  const close = (ok: boolean) => {
    setLinking(false);
    closeGate(ok);
  };
  return (
    <Dialog
      title={linking ? 'Hesabını bu cihaza taşı' : 'Seni nasıl çağıralım?'}
      onClose={() => close(false)}
    >
      {linking ? (
        <LinkForm onDone={() => close(true)} />
      ) : (
        <IdentityForm action="Devam et" onDone={() => close(true)} />
      )}
      <Button variant="ghost" size="sm" onClick={() => setLinking(!linking)}>
        {linking ? 'Yeni takma adla başla' : 'Zaten hesabım var, kodla geç'}
      </Button>
    </Dialog>
  );
}
