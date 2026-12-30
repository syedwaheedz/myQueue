// The WhatsApp booking conversation, kept free of Deno and network code so it can be tested
// with Node (bot.test.ts). index.ts connects it to Meta's webhook and the database.
//
//   Patient: BOOK rao-clinic          (typed for them by the clinic's wa.me link)
//   Bot:     pick a section           (only when the place takes home bookings in more than one)
//   Bot:     "Please send the patient's name"
//   Patient: Lakshmi
//   Bot:     [Book token] [Cancel]
//   Bot:     "Token 14 at Rao Clinic ... live link"
// Later, notify-turn sends "Please confirm" with an [I'm coming] button, which lands here too.

export interface Session {
  waId: string;
  placeId: string | null;
  queueId: string | null;
  step: 'start' | 'queue' | 'name' | 'confirm';
  patientName: string | null;
}
export interface PlaceInfo { id: string; slug: string; name: string }
export interface QueueInfo { id: string; code: string; name: string; paused: boolean; waiting: number; current: number }
export interface MyToken {
  queueId: string; queueName: string; placeName: string; placeSlug: string; code: string;
  number: number; status: string; ahead: number;
}
export interface Store {
  placeBySlug(slug: string): Promise<PlaceInfo | null>;
  placeById(id: string): Promise<PlaceInfo | null>;
  /** Open queues of a place that take home bookings. */
  bookableQueues(placeId: string): Promise<QueueInfo[]>;
  getSession(waId: string): Promise<Session | null>;
  saveSession(s: Session): Promise<void>;
  clearSession(waId: string): Promise<void>;
  /** Throws an Error whose message can be shown to the patient. */
  book(queueId: string, name: string, phone: string): Promise<{ number: number; existing: boolean }>;
  cancel(queueId: string, phone: string): Promise<number | null>;
  confirm(queueId: string, number: number): Promise<boolean>;
  reenable(queueId: string, phone: string): Promise<number | null>;
  /** Today's home bookings made from this phone. */
  myTokens(phone: string): Promise<MyToken[]>;
  /** Sends this phone the confirm alerts for a token. */
  subscribe(queueId: string, number: number, waTo: string, waFrom: string): Promise<void>;
}
export interface Incoming {
  from: string; // the patient's WhatsApp number, digits only
  phoneNumberId: string; // the business number it was sent to
  text?: string;
  buttonId?: string; // tapped reply button
  listId?: string; // picked list row
}
export interface Outgoing {
  text: string;
  buttons?: { id: string; title: string }[]; // up to 3, titles up to 20 characters
  list?: { button: string; rows: { id: string; title: string; description?: string }[] }; // up to 10 rows
}
export interface Links { queueLink(slug: string, code: string, number: number): string }

const HELP = 'Hello! To book a token, open your clinic\'s WhatsApp booking link, or send BOOK and the clinic code, for example: BOOK rao-clinic\n'
  + 'Reply STATUS to see your token, or CANCEL to give up your place.\n'
  + 'టోకెన్ బుక్ చేయడానికి BOOK మరియు క్లినిక్ కోడ్ పంపండి.';
const say = (text: string, extra: Partial<Outgoing> = {}): Outgoing[] => [{ text, ...extra }];
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export async function handle(store: Store, msg: Incoming, links: Links): Promise<Outgoing[]> {
  const text = (msg.text ?? '').trim();
  const word = text.split(/\s+/)[0]?.toUpperCase() ?? '';

  // Buttons on alerts sent by notify-turn
  if (msg.buttonId?.startsWith('confirm:')) {
    const [, queueId, n] = msg.buttonId.split(':');
    const ok = await store.confirm(queueId, Number(n));
    return say(ok
      ? `Thank you. Token ${n} is confirmed. Please come to the clinic now.\nధన్యవాదాలు. టోకెన్ ${n} నిర్ధారించబడింది. దయచేసి ఇప్పుడే రండి.`
      : `Token ${n} is not waiting any more. Reply STATUS to see your tokens.`);
  }
  if (msg.buttonId?.startsWith('back:')) {
    const [, queueId, n] = msg.buttonId.split(':');
    const back = await store.reenable(queueId, msg.from);
    return say(back
      ? `Token ${back} is back on. You go in right after the person who is inside now. Please come now.\nటోకెన్ ${back} మళ్లీ ప్రారంభమైంది. దయచేసి ఇప్పుడే రండి.`
      : `Token ${n} could not be turned back on. It may be from another day. Send BOOK and the clinic code for a new token.`);
  }

  if (word === 'STATUS') {
    const mine = (await store.myTokens(msg.from)).filter(t => t.status === 'waiting' || t.status === 'serving' || t.status === 'lapsed');
    if (!mine.length) return say('You have no token booked on WhatsApp today.\n\n' + HELP);
    return mine.map(t => t.status === 'lapsed'
      ? { text: `${t.placeName}, ${t.queueName}: token ${t.number} was cancelled because it was not confirmed.`, buttons: [{ id: `back:${t.queueId}:${t.number}`, title: 'Back in line' }] }
      : { text: t.status === 'serving'
          ? `${t.placeName}, ${t.queueName}: token ${t.number}, it is your turn now. Please go in.`
          : `${t.placeName}, ${t.queueName}: token ${t.number}, ${t.ahead} ahead of you.\nLive: ${links.queueLink(t.placeSlug, t.code, t.number)}` });
  }
  if (word === 'CANCEL') {
    await store.clearSession(msg.from);
    const waiting = (await store.myTokens(msg.from)).filter(t => t.status === 'waiting');
    if (!waiting.length) return say('There is no waiting token to cancel.');
    const done: string[] = [];
    for (const t of waiting) if (await store.cancel(t.queueId, msg.from)) done.push(`${t.placeName} token ${t.number}`);
    return say(done.length ? `Cancelled: ${done.join(', ')}. Thank you for letting the clinic know.` : 'There is no waiting token to cancel.');
  }

  if (word === 'BOOK') {
    const slug = text.split(/\s+/)[1]?.toLowerCase() ?? '';
    const place = /^[a-z0-9-]{3,40}$/.test(slug) ? await store.placeBySlug(slug) : null;
    if (!place) return say(`I could not find a clinic with the code "${clip(slug, 40)}". Please check the link or poster.`);
    return startBooking(store, msg.from, place);
  }

  const s = await store.getSession(msg.from);
  if (!s || !s.placeId) return say(HELP);
  const place = await store.placeById(s.placeId);
  if (!place) { await store.clearSession(msg.from); return say(HELP); }

  if (s.step === 'queue') {
    const queues = await store.bookableQueues(place.id);
    const picked = queues.find(q => msg.listId === `queue:${q.id}`);
    if (!picked) return pickQueue(place, queues);
    await store.saveSession({ ...s, queueId: picked.id, step: 'name' });
    return say(`${picked.name} at ${place.name}. Please send the patient's name.\nదయచేసి రోగి పేరు పంపండి.`);
  }
  if (s.step === 'name') {
    const name = text.replace(/\s+/g, ' ').slice(0, 60);
    if (name.length < 2 || msg.buttonId || msg.listId) return say("Please send the patient's name as a message.");
    const q = (await store.bookableQueues(place.id)).find(x => x.id === s.queueId);
    if (!q) { await store.clearSession(msg.from); return say('This section stopped taking home bookings. Send BOOK and the clinic code to start again.'); }
    await store.saveSession({ ...s, patientName: name, step: 'confirm' });
    return say(`Book a token for ${name}?\n${place.name}, ${q.name}. Now serving ${q.current || 'none yet'}, ${q.waiting} waiting.`,
      { buttons: [{ id: 'book', title: 'Book token' }, { id: 'stop', title: 'Cancel' }] });
  }
  if (s.step === 'confirm') {
    if (msg.buttonId === 'stop' || word === 'NO') { await store.clearSession(msg.from); return say('Not booked. Send BOOK and the clinic code any time.'); }
    if (msg.buttonId !== 'book' && word !== 'YES') {
      return say('Please tap Book token or Cancel.', { buttons: [{ id: 'book', title: 'Book token' }, { id: 'stop', title: 'Cancel' }] });
    }
    const q = (await store.bookableQueues(place.id)).find(x => x.id === s.queueId);
    if (!q || !s.patientName) { await store.clearSession(msg.from); return say('Something changed. Send BOOK and the clinic code to start again.'); }
    try {
      const r = await store.book(q.id, s.patientName, msg.from);
      await store.subscribe(q.id, r.number, msg.from, msg.phoneNumberId);
      await store.clearSession(msg.from);
      const ahead = Math.max(0, q.waiting + (q.current ? 1 : 0));
      return say(`${r.existing ? 'You already have' : 'Booked:'} token ${r.number} at ${place.name}, ${q.name}.\n`
        + (r.existing ? '' : `About ${ahead} ahead of you.\n`)
        + `Live: ${links.queueLink(place.slug, q.code, r.number)}\n`
        + "When your turn is close, I'll ask you here to confirm you are coming. If you don't answer that and one reminder, the token is cancelled.\n"
        + `టోకెన్ ${r.number} బుక్ అయింది. మీ వంతు దగ్గరైనప్పుడు ఇక్కడ నిర్ధారించండి.\n`
        + 'Reply STATUS any time, or CANCEL to give up your place.');
    } catch (e) {
      await store.clearSession(msg.from);
      return say(`Could not book: ${e instanceof Error ? e.message : 'please try again later'}.`);
    }
  }
  return startBooking(store, msg.from, place);
}

async function startBooking(store: Store, waId: string, place: PlaceInfo): Promise<Outgoing[]> {
  const queues = await store.bookableQueues(place.id);
  if (!queues.length) {
    await store.clearSession(waId);
    return say(`${place.name} is not taking WhatsApp bookings right now. You can still go to the clinic and scan the QR code there.`);
  }
  if (queues.length === 1) {
    await store.saveSession({ waId, placeId: place.id, queueId: queues[0].id, step: 'name', patientName: null });
    return say(`Welcome to ${place.name}${queues[0].name !== 'General' ? `, ${queues[0].name}` : ''}. Please send the patient's name.\nదయచేసి రోగి పేరు పంపండి.`);
  }
  await store.saveSession({ waId, placeId: place.id, queueId: null, step: 'queue', patientName: null });
  return pickQueue(place, queues);
}

function pickQueue(place: PlaceInfo, queues: QueueInfo[]): Outgoing[] {
  return say(`Welcome to ${place.name}. Which section do you want a token for?`, {
    list: {
      button: 'Pick a section',
      rows: queues.slice(0, 10).map(q => ({ id: `queue:${q.id}`, title: clip(q.name, 24), description: q.paused ? 'Paused now' : `${q.waiting} waiting` })),
    },
  });
}
