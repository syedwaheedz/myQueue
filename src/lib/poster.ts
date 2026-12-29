// Builds the printable A4 "Scan to join the queue" poster as plain HTML.
import qrcode from 'qrcode-generator';
import { T } from './i18n';

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function qrSvg(value: string, cell = 10): string {
  const q = qrcode(0, 'M');
  q.addData(value);
  q.make();
  return q.createSvgTag({ cellSize: cell, margin: 2, scalable: true });
}

export interface PosterInput {
  placeName: string; queueName: string; address: string | null; logoUrl: string | null;
  link: string; selfJoin: boolean;
  /** Set for a daily QR sheet: the date it works on, printed in large type. */
  validDay?: string | null;
  /** 'wa': a poster for booking from home on WhatsApp. */
  kind?: 'queue' | 'wa';
}

export function posterHtml(i: PosterInput): string {
  const wa = i.kind === 'wa';
  const head = wa ? T.bookWa : i.selfJoin ? T.scanJoin : T.scan;
  const section = i.queueName && i.queueName !== 'General' ? `<div class="band">${esc(i.queueName)}</div>` : '';
  const steps = wa
    ? ['Scan the code to open WhatsApp', 'Send the message, pick the section and send the patient\'s name', 'Come when WhatsApp asks you to confirm']
    : i.selfJoin
    ? ['Scan the code with your phone camera', 'Type your name and tap Get my token', 'Wait anywhere. Confirm when your phone asks, then come back']
    : ['Scan the code with your phone camera', 'Type the token number the desk gave you', 'Wait anywhere and watch the live number'];
  const valid = i.validDay
    ? `<div class="valid">${esc(T.todayOnly.en)}: ${esc(i.validDay)}<span>${esc(T.todayOnly.te)}</span></div>` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(i.placeName)} poster</title>
<style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, 'Segoe UI', Roboto, 'Noto Sans Telugu', sans-serif; color: #15181b; }
  .page { width: 210mm; height: 297mm; padding: 16mm 14mm; display: flex; flex-direction: column; align-items: center; text-align: center; }
  .logo { max-width: 46mm; max-height: 30mm; object-fit: contain; margin-bottom: 4mm; }
  h1 { font-size: 30pt; margin: 0; line-height: 1.1; }
  .band { margin-top: 6mm; background: #0b5d63; color: #fff; font-size: 26pt; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; padding: 3mm 10mm; border-radius: 3mm; }
  .scan { font-size: 28pt; font-weight: 800; margin-top: 9mm; }
  .te { font-size: 18pt; color: #444; margin-top: 1mm; }
  .qr { width: 110mm; height: 110mm; margin: 7mm 0 5mm; }
  .qr svg { width: 100%; height: 100%; }
  ol { text-align: left; font-size: 14pt; line-height: 1.6; margin: 2mm 0 0; padding-left: 8mm; }
  .noapp { font-size: 12pt; color: #444; margin-top: 3mm; }
  .addr { margin-top: auto; font-size: 13pt; color: #333; }
  .by { font-size: 9pt; color: #888; margin-top: 2mm; }
  .valid { margin-top: 3mm; border: 1.2mm solid #c62828; color: #c62828; border-radius: 3mm; padding: 2mm 6mm; font-size: 20pt; font-weight: 800; }
  .valid span { display: block; font-size: 13pt; font-weight: 600; }
</style></head><body><div class="page">
  ${i.logoUrl ? `<img class="logo" src="${esc(i.logoUrl)}" alt="">` : ''}
  <h1>${esc(i.placeName)}</h1>
  ${section}
  <div class="scan">${esc(head.en)}</div>
  <div class="te">${esc(head.te)}</div>
  ${valid}
  <div class="qr">${qrSvg(i.link)}</div>
  <ol>${steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>
  ${wa ? '' : `<div class="noapp">${esc(T.noApp.en)} · ${esc(T.noApp.te)}</div>`}
  ${i.address ? `<div class="addr">${esc(i.address)}</div>` : ''}
  <div class="by">${wa ? 'WhatsApp' : esc(i.link.replace(/^https?:\/\//, '').replace(/\?.*$/, ''))} · myQueue</div>
</div></body></html>`;
}
