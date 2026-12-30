import React, { useEffect, useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, Share, Switch, Text, View } from 'react-native';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Bi, Button, Card, Field, LedPanel, Muted, Notice, Screen, SectionTitle, SmallButton, StaleNotice, page } from '../../../components/ui';
import { usePlace, useQueueState } from '../../../lib/useQueue';
import { formatDay, summarise, waNumber, type Place, type Queue, type Token } from '../../../lib/queue';
import { backend, type DayCode, type Role } from '../../../lib/backend';
import { joinLink, placeLink, queueLink, whatsappBookLink } from '../../../lib/config';
import { confirm, notify } from '../../../lib/confirm';
import { usePalette } from '../../../lib/theme';

export default function FrontDesk() {
  const p = usePalette();
  const { slug, q } = useLocalSearchParams<{ slug: string; q?: string }>();
  const { place, queues, error, reload } = usePlace(slug);
  const [role, setRole] = useState<Role | null>(null);
  useEffect(() => { backend.myPlaces().then(cs => setRole(cs.find(c => c.slug === slug)?.role ?? null)).catch(() => setRole(null)); }, [slug]);
  useFocusEffect(React.useCallback(() => { reload(); }, [reload]));

  if (error) return <Screen style={{ padding: 20 }}><Notice text={error} /></Screen>;
  if (!place) return <Screen style={{ padding: 20 }}><Muted>Loading…</Muted></Screen>;
  const open = queues.filter(x => x.active);
  const queue = open.find(x => x.code === q) ?? open[0] ?? null;

  return (
    <Screen>
      <Stack.Screen options={{ title: place.name }} />
      {open.length > 1 && (
        <ScrollView horizontal style={{ flexGrow: 0, borderBottomWidth: 1, borderColor: p.line }} contentContainerStyle={{ paddingHorizontal: 12, gap: 8, paddingVertical: 8 }}>
          {open.map(x => {
            const on = x.id === queue?.id;
            return (
              <Pressable key={x.id} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => router.setParams({ q: x.code })}
                style={{ minHeight: 44, paddingHorizontal: 16, borderRadius: 22, justifyContent: 'center', backgroundColor: on ? p.act : p.panel }}>
                <Text style={{ color: on ? p.actInk : p.ink, fontWeight: '700' }}>{x.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
      {queue ? <Desk key={queue.id} place={place} queue={queue} role={role} /> : (
        <View style={{ padding: 20, gap: 12 }}>
          <Notice text="No queue is switched on here." />
          {role === 'owner' && <Button label="Open settings" onPress={() => router.push({ pathname: '/staff/[slug]/settings', params: { slug: place.slug } })} />}
        </View>
      )}
    </Screen>
  );
}

/** Today's QR (printable sheet and display board) and the WhatsApp booking link. */
function QrCard({ place, queue, role }: { place: Place; queue: Queue; role: Role | null }) {
  const daily = queue.selfJoin && queue.dailyQr;
  const [code, setCode] = useState<DayCode | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (daily) backend.todayCode(place).then(setCode).catch(() => setCode(null));
  }, [daily, place]);
  const waLink = queue.remoteBooking ? whatsappBookLink(place.slug) : '';
  const poster = (kind?: 'wa') => router.push({ pathname: '/poster/[slug]/[code]', params: kind ? { slug: place.slug, code: queue.code, kind } : { slug: place.slug, code: queue.code } });
  const board = async () => {
    setBusy('board');
    try { router.push({ pathname: '/board/[slug]', params: { slug: place.slug, b: await backend.boardKey(place) } }); }
    catch (e) { notify('Could not open the board', e instanceof Error ? e.message : 'Please try again.'); }
    setBusy(null);
  };
  const renew = async () => {
    if (!(await confirm('Make a new QR now?', "Use this if today's QR was shared outside the clinic. Sheets printed earlier today stop working, so print a new one. The display board changes within 5 minutes.", 'Make new QR'))) return;
    setBusy('renew');
    try { setCode(await backend.newCode(place)); } catch (e) { notify('Could not make a new QR', e instanceof Error ? e.message : 'Please try again.'); }
    setBusy(null);
  };
  const resetBoard = async () => {
    if (!(await confirm('Give the board a new link?', 'Boards opened with the old link stop showing the QR. Open the display board again from this screen on the screen you use.', 'New link'))) return;
    try { await backend.resetBoardKey(place); notify('Done', 'Open the display board again from this screen.'); } catch (e) { notify('Could not change it', e instanceof Error ? e.message : 'Please try again.'); }
  };
  return (
    <Card>
      <SectionTitle>{daily ? "Today's QR and display" : 'QR poster and display'}</SectionTitle>
      <Muted>{daily
        ? `The QR changes every day, so photos and old printouts stop working. ${code ? `Today's QR works on ${formatDay(code.day)} only.` : ''} Print a new sheet each morning for the notice board, so people can join even when the screen is off.`
        : queue.selfJoin ? 'People scan the poster to join this queue by themselves.' : 'Scan to join is off for this queue. The poster lets people track their token.'}</Muted>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Button kind="primary" label={daily ? "Print today's QR" : 'Print poster'} onPress={() => poster()} />
        <Button label="Display board" busy={busy === 'board'} onPress={board} />
        {!daily && <Button label="Share link" onPress={() => Share.share({ message: queue.selfJoin ? joinLink(place.slug, queue.code) : placeLink(place.slug) })} />}
      </View>
      {waLink ? (
        <>
          <Muted>People at home book on WhatsApp. Share this link, or print a WhatsApp poster for outside the clinic.</Muted>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Button label="Share WhatsApp booking link" onPress={() => Share.share({ message: `Book a token at ${place.name} on WhatsApp: ${waLink}` })} />
            <Button label="WhatsApp poster" onPress={() => poster('wa')} />
          </View>
        </>
      ) : queue.remoteBooking ? <Muted>WhatsApp booking is on, but this app has no WhatsApp number set yet (see the setup guide).</Muted> : null}
      {daily && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <SmallButton label={busy === 'renew' ? 'Making…' : 'Make a new QR now'} onPress={renew} />
          {role === 'owner' && <SmallButton label="New display board link" onPress={resetBoard} />}
        </View>
      )}
    </Card>
  );
}

function Desk({ place, queue, role }: { place: Place; queue: Queue; role: Role | null }) {
  const p = usePalette();
  const { state, error, refresh } = useQueueState(queue, true);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [issued, setIssued] = useState<Token | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [note, setNote] = useState('');
  const [home, setHome] = useState(false);

  if (!state) return <View style={{ padding: 20 }}>{error ? <Notice text={error} /> : <Muted>Loading…</Muted>}</View>;
  const m = summarise(state, queue);

  const act = async (key: string, f: () => Promise<unknown>) => {
    setBusy(key);
    try { await f(); await refresh(); }
    catch (e) { notify('Could not do that', e instanceof Error ? e.message : 'Please check the internet connection and try again.'); }
    setBusy(null);
  };
  const waMessage = (t: Token) =>
    `${place.name}${queue.name !== 'General' ? ` (${queue.name})` : ''}: your token is ${t.number}. Track it live: ${queueLink(place.slug, queue.code, t.number)}\nమీ టోకెన్ నంబర్ ${t.number}. ఇక్కడ లైవ్‌గా చూడండి.`;
  const sendWa = (t: Token) => {
    Linking.openURL(`https://wa.me/${waNumber(t.phone)}?text=${encodeURIComponent(waMessage(t))}`).catch(() => notify('WhatsApp', 'Could not open WhatsApp on this phone.'));
  };
  const Row = ({ t, action }: { t: Token; action: React.ReactNode }) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderColor: p.line, paddingVertical: 8 }}>
      <Text style={{ width: 52, fontSize: 22, fontWeight: '800', color: p.ink }}>{t.number}</Text>
      <Text numberOfLines={1} style={{ flex: 1, color: p.mute }}>{t.name || 'No name'}{t.phone ? ` · ${t.phone}` : ''}{t.source === 'self' ? ' · joined by QR' : t.source === 'remote' ? ' · home booking' : ''}{t.status === 'lapsed' ? ' · did not confirm' : t.confirm === 'confirmed' ? ' · confirmed' : t.confirm ? ' · asked to confirm' : ''}</Text>
      {action}
    </View>
  );
  const nav = (pathname: '/staff/[slug]/settings' | '/staff/[slug]/report') => router.push({ pathname, params: { slug: place.slug } });

  return (
    <ScrollView contentContainerStyle={page}>
      <Muted>{queue.name} · {state.day} · {state.lastIssued} tokens today{queue.dailyLimit ? ` of ${queue.dailyLimit}` : ''}{backend.mode === 'demo' ? ' · demo' : ''}</Muted>
      <StaleNotice error={error} />
      <LedPanel number={m.current} size={110} />
      {state.paused && <Notice text={`Queue paused${state.notice ? ': ' + state.notice : ''}. Nobody can join by QR until you resume.`} />}
      <Button kind="primary" big label={m.waiting.length ? `Next → ${m.waiting[0].number}` : 'Nobody waiting'} disabled={!m.waiting.length} busy={busy === 'next'} onPress={() => act('next', () => backend.next(queue, false))} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label={m.serving ? `Not here: skip ${m.serving.number}` : 'Skip'} disabled={!m.serving} busy={busy === 'skip'} onPress={() => act('skip', () => backend.next(queue, true))} />
        <Button label={state.paused ? 'Resume queue' : 'Pause queue'} busy={busy === 'pause'} onPress={() => state.paused ? act('pause', () => backend.pause(queue, false, '')) : setPauseOpen(true)} />
      </View>

      <Card>
        <Bi en="New token at the desk" te="కొత్త టోకెన్" size={18} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <Field label="Name (optional)" value={name} onChangeText={setName} maxLength={60} />
          <Field label="WhatsApp number (optional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={16} placeholder="10 digits" />
        </View>
        {queue.remoteBooking && (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
            <Text style={{ color: p.ink, fontSize: 16, flex: 1 }}>Booked from home (for example by phone)</Text>
            <Switch value={home} onValueChange={setHome} accessibilityLabel="Booked from home" />
          </View>
        )}
        <Button kind="primary" label={`Give ${home ? 'home booking' : 'token'} ${state.lastIssued + 1}`} busy={busy === 'issue'} onPress={() => act('issue', async () => {
          const n = await backend.issue(queue, name, phone, home && queue.remoteBooking);
          setIssued({ number: n, status: 'waiting', name: name.trim(), phone: phone.replace(/[^0-9+]/g, '') });
          setName(''); setPhone('');
        })} />
        {issued && (
          <View style={{ borderWidth: 2, borderStyle: 'dashed', borderColor: p.act, borderRadius: 12, padding: 12, gap: 8 }}>
            <Text style={{ color: p.ink, fontSize: 16 }}>Token <Text style={{ fontSize: 34, fontWeight: '800', color: p.act }}>{issued.number}</Text>{issued.name ? ` for ${issued.name}` : ''}</Text>
            {issued.phone ? <Button kind="primary" label="Send on WhatsApp" onPress={() => sendWa(issued)} />
              : <Button label="Share tracking link" onPress={() => Share.share({ message: waMessage(issued) })} />}
          </View>
        )}
      </Card>

      <Card>
        <SectionTitle>Waiting ({m.waiting.length})</SectionTitle>
        {m.waiting.length ? m.waiting.map(t => <Row key={t.number} t={t} action={t.phone ? <SmallButton label="WhatsApp" onPress={() => sendWa(t)} /> : null} />) : <Muted>Nobody waiting.</Muted>}
      </Card>
      <Card>
        <SectionTitle>Skipped or not confirmed ({m.skipped.length})</SectionTitle>
        {m.skipped.length ? m.skipped.map(t => <Row key={t.number} t={t} action={<SmallButton label="Recall" onPress={() => act('recall', () => backend.recall(queue, t.number))} />} />)
          : <Muted>Tap "Not here" when a person does not come in. Recall them here when they return.</Muted>}
      </Card>

      <QrCard place={place} queue={queue} role={role} />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Button label="Visit report" onPress={() => nav('/staff/[slug]/report')} />
        {role === 'owner' && <Button label="Settings" onPress={() => nav('/staff/[slug]/settings')} />}
      </View>

      <Card>
        <SectionTitle>End of day</SectionTitle>
        <Muted>Each queue starts again from 1 every day by itself, and visitors' names and numbers are cleared overnight. Use this to clear today's tokens now.</Muted>
        <Button kind="danger" label="Start again from 1" busy={busy === 'reset'} onPress={async () => {
          if (await confirm('Start again from 1?', `This clears today's tokens for ${queue.name}.`, 'Clear')) act('reset', () => backend.startDay(queue));
        }} />
      </Card>

      <Modal visible={pauseOpen} transparent animationType="fade" onRequestClose={() => setPauseOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 }}>
          <Card style={{ backgroundColor: p.bg }}>
            <SectionTitle>Pause the queue</SectionTitle>
            <Field label="Message for visitors (optional)" value={note} onChangeText={setNote} maxLength={140} placeholder="Doctor back at 6 PM" />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button label="Cancel" onPress={() => setPauseOpen(false)} />
              <Button kind="primary" label="Pause" onPress={() => { setPauseOpen(false); act('pause', () => backend.pause(queue, true, note)); setNote(''); }} />
            </View>
          </Card>
        </View>
      </Modal>
    </ScrollView>
  );
}
