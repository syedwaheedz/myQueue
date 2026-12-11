import React from 'react';
import { Text, View } from 'react-native';
import { captureError } from '../lib/monitoring';

interface State { failed: boolean }

/** Keeps a crash in one screen from closing the app, and reports it when crash reporting is set up. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { failed: false };
  static getDerivedStateFromError(): State { return { failed: true }; }
  componentDidCatch(error: Error) { captureError(error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 16 }}>
        <Text style={{ fontSize: 22, fontWeight: '800' }}>Something went wrong</Text>
        <Text style={{ fontSize: 16 }}>Please go back and try again. Your token is safe.</Text>
        <Text accessibilityRole="button" onPress={() => this.setState({ failed: false })} style={{ fontSize: 18, fontWeight: '700', color: '#0b5d63', paddingVertical: 12 }}>Try again</Text>
      </View>
    );
  }
}
