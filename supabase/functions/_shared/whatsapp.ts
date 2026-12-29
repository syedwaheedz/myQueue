// Sends one WhatsApp message through Meta's Cloud API. Used by the whatsapp bot and notify-turn.
// Secrets: WA_ACCESS_TOKEN (a system user token with whatsapp_business_messaging),
// optional WA_GRAPH_VERSION (default v23.0).
export interface WaMessage {
  text: string;
  buttons?: { id: string; title: string }[];
  list?: { button: string; rows: { id: string; title: string; description?: string }[] };
}

export async function sendWhatsApp(fromPhoneNumberId: string, to: string, m: WaMessage): Promise<boolean> {
  const token = Deno.env.get('WA_ACCESS_TOKEN');
  if (!token) { console.error('WA_ACCESS_TOKEN is not set'); return false; }
  const version = Deno.env.get('WA_GRAPH_VERSION') ?? 'v23.0';
  const body = m.buttons?.length
    ? { type: 'interactive', interactive: { type: 'button', body: { text: m.text.slice(0, 1024) },
        action: { buttons: m.buttons.slice(0, 3).map(b => ({ type: 'reply', reply: { id: b.id.slice(0, 256), title: b.title.slice(0, 20) } })) } } }
    : m.list?.rows.length
    ? { type: 'interactive', interactive: { type: 'list', body: { text: m.text.slice(0, 1024) },
        action: { button: m.list.button.slice(0, 20), sections: [{ title: 'Sections', rows: m.list.rows.slice(0, 10).map(r => ({
          id: r.id.slice(0, 200), title: r.title.slice(0, 24), ...(r.description ? { description: r.description.slice(0, 72) } : {}) })) }] } } }
    : { type: 'text', text: { body: m.text.slice(0, 4096), preview_url: false } };
  const res = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(fromPhoneNumberId)}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, ...body }),
  });
  if (!res.ok) console.error('WhatsApp send failed', res.status, (await res.text()).slice(0, 300));
  return res.ok;
}
