import { Redirect, useLocalSearchParams } from 'expo-router';

// Older one-queue links (/q/<place>?t=5) open the place's main queue.
export default function OldQueueLink() {
  const { slug, t } = useLocalSearchParams<{ slug: string; t?: string }>();
  return <Redirect href={{ pathname: '/q/[slug]/[code]', params: t ? { slug, code: 'main', t } : { slug, code: 'main' } }} />;
}
