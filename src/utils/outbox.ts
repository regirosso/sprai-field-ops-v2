// Envío de los reportes que quedaron pendientes por falta de conexión.
import { sendReportPayload } from './pdfExport';
import { listOutbox, getOutboxItem, removeFromOutbox, updateOutboxItem } from './offlineStore';

let inFlight: Promise<{ sent: number }> | null = null;

// Evita que dos pestañas manden lo mismo a la vez (si el navegador soporta Web Locks).
async function withFlushLock<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  const locks = (navigator as any).locks;
  if (!locks || !locks.request) return fn();
  return locks.request('sprai-outbox-flush', { ifAvailable: true }, async (lock: any) => (lock ? fn() : fallback));
}

// force = true: también reintenta los reportes que Google rechazó antes (botón "Enviar ahora").
export async function flushOutbox(opts: { force?: boolean } = {}): Promise<{ sent: number }> {
  // Si ya hay un envío en curso, esperamos a que termine y devolvemos SU resultado
  // (así quien llamó después también se entera de que se envió, y no muestra "ENVIAR AHORA" antes de tiempo).
  if (inFlight) {
    const result = await inFlight;
    return opts.force ? flushOutbox(opts) : result;
  }
  const run = withFlushLock(async () => {
    let sent = 0;
    const metas = await listOutbox();
    for (const meta of metas) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) break;
      if (meta.definitiveError && !opts.force) continue;
      const item = await getOutboxItem(meta.reportId);
      if (!item) continue;
      const outcome = await sendReportPayload(item.payload);
      if (outcome.ok) {
        await removeFromOutbox(item.reportId);
        sent++;
      } else {
        await updateOutboxItem(item.reportId, {
          attempts: (item.attempts || 0) + 1,
          lastError: outcome.error,
          definitiveError: outcome.definitive,
        });
        if (!outcome.definitive) break; // sin señal: no seguimos con los demás
      }
    }
    return { sent };
  }, { sent: 0 });
  inFlight = run;
  try {
    return await run;
  } finally {
    inFlight = null;
  }
}

// Baja el PDF de un reporte pendiente (por si lo necesitan antes de que se envíe).
export async function descargarPdfPendiente(reportId: string): Promise<void> {
  const item = await getOutboxItem(reportId);
  const b64: string = item?.payload?.base64 || '';
  if (!item || !b64) return;
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = item.filename || 'Reporte.pdf';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
