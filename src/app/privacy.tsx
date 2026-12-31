import React from 'react';
import { ScrollView, Text } from 'react-native';
import { H1, Muted, Screen, SectionTitle, page } from '../components/ui';
import { usePalette } from '../lib/theme';

// Plain-language privacy notice. The business running myQueue should review it, add its legal name and contact, and host it at /privacy.
export default function Privacy() {
  const p = usePalette();
  const P = ({ children }: { children: React.ReactNode }) => <Text style={{ color: p.ink, fontSize: 16, lineHeight: 24 }}>{children}</Text>;
  return (
    <Screen>
      <ScrollView contentContainerStyle={[page, { maxWidth: 640, padding: 24 }]}>
        <H1>Privacy</H1>
        <Muted>Last updated 29 December 2026</Muted>
        <SectionTitle>Visitors</SectionTitle>
        <P>When you join a queue we keep the name and mobile number you type, your token number, and the time. Only the staff of that place can see your name and number, to call you in. They are cleared after the end of each day. Token numbers and times are kept for up to 90 days, without names, for the place's visit report.</P>
        <P>To stop one phone from taking many tokens, we keep a random code made on your phone and the internet address you joined from, for that day only.</P>
        <P>If you turn on alerts, we keep your phone's or browser's alert address until the end of the day, only to tell you when your turn is near and to ask you to confirm you are coming.</P>
        <P>If you book on WhatsApp, we keep your WhatsApp number and the patient's name for that day, to book the token, send you its alerts and answer your messages. Messages pass through WhatsApp, run by Meta, under WhatsApp's own terms. The booking conversation is deleted within a day.</P>
        <SectionTitle>Businesses and staff</SectionTitle>
        <P>Staff sign in with an email address. We keep that email, the places you work at, and your role. You can delete your account from the app at any time, which also deletes places where you are the only owner.</P>
        <SectionTitle>What we don't do</SectionTitle>
        <P>We don't sell your data, show ads, or track you across other apps or websites. The camera is used only to read a QR code and nothing is recorded.</P>
        <SectionTitle>Where data is kept</SectionTitle>
        <P>Data is stored with Supabase in its Mumbai, India region. Crash reports, if turned on, go to Sentry without names, numbers or internet addresses.</P>
        <SectionTitle>Contact</SectionTitle>
        <P>Ask at the place where you joined the queue, or contact the operator of this app.</P>
      </ScrollView>
    </Screen>
  );
}
