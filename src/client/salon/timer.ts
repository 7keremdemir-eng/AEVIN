/** `ms` sonra çalıştırır; dönen fonksiyon vazgeçer. */
export type Later = (ms: number, job: () => void) => () => void;

const SOURCE = 'onmessage = ({ data: [id, ms] }) => setTimeout(() => postMessage(id), ms);';

/**
 * Arka plandaki sekmede zamanlayıcılar dakikada bire kadar yavaşlar. Masaları
 * yürüten sekme gecikmesin diye saati bir Worker tutar.
 */
export function steadyTimer(): Later {
  const jobs = new Map<number, () => void>();
  let nextId = 1;
  const ring = (id: number) => {
    const job = jobs.get(id);
    jobs.delete(id);
    job?.();
  };
  let worker: Worker | null = null;
  try {
    worker = new Worker(URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' })));
    worker.onmessage = ({ data }) => ring(data as number);
  } catch {
    // Worker açılamıyorsa sıradan zamanlayıcı da iş görür.
  }
  return (ms, job) => {
    const id = nextId++;
    jobs.set(id, job);
    const wait = Math.max(0, ms);
    if (worker) worker.postMessage([id, wait]);
    else setTimeout(() => ring(id), wait);
    return () => void jobs.delete(id);
  };
}
