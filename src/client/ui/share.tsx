import { Check, Copy, MessageCircle, Share2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { renderSVG } from 'uqr';
import { pageUrl } from '../base';
import { toast } from '../state/app';
import { Button } from './kit';

export const roomLink = (code: string): string => pageUrl(`/oda/${code}`);

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Eski tarayıcı ya da güvenli olmayan bağlantı: elle seçip kopyala.
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    (document.querySelector('dialog[open]') ?? document.body).append(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    return copied;
  }
}

/** Telefonda paylaşma menüsünü açar, yoksa linki kopyalar. */
export async function shareLink(url: string, text: string): Promise<void> {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title: 'Tavla', text, url });
      return;
    } catch (error) {
      if ((error as Error).name === 'AbortError') return;
    }
  }
  toast((await copyText(url)) ? 'Link kopyalandı' : 'Kopyalanamadı; linki adres çubuğundan al', 'info');
}

export function ShareButtons({ url, text }: { url: string; text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2200);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    if (await copyText(url)) setCopied(true);
    else toast('Kopyalanamadı; linki elle seçip kopyala', 'error');
  };
  return (
    <div className="share">
      <div className="share-link">
        <input
          className="input"
          readOnly
          value={url.replace(/^https?:\/\//, '')}
          aria-label="Oda linki"
          onFocus={(event) => event.target.select()}
        />
        <Button variant="primary" onClick={copy}>
          {copied ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}
          {copied ? 'Kopyalandı' : 'Kopyala'}
        </Button>
      </div>
      <div className="share-apps">
        <a
          className="btn"
          href={`https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`}
          target="_blank"
          rel="noreferrer"
        >
          <MessageCircle size={18} aria-hidden="true" /> WhatsApp
        </a>
        {'share' in navigator && (
          <Button onClick={() => shareLink(url, text)}>
            <Share2 size={18} aria-hidden="true" /> Paylaş
          </Button>
        )}
      </div>
    </div>
  );
}

export function QrCode({ text, label }: { text: string; label: string }) {
  const image = useMemo(
    () =>
      `data:image/svg+xml,${encodeURIComponent(renderSVG(text, { border: 2, whiteColor: '#f4ecdd', blackColor: '#14221f' }))}`,
    [text],
  );
  return <img className="qr" src={image} alt={label} width={132} height={132} />;
}
