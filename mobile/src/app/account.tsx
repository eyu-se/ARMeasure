import { useState } from 'react';
import { Alert, Linking } from 'react-native';
import { Body, Button, Card, Field, H2, Notice, Page } from '../components/ui';
import { cleanServer, clearPhone, deleteAccount, holdsData, signIn, syncNow, unsent, useStore } from '../lib/store';

export default function Account() {
  const s = useStore(), waiting = unsent(s);
  const [server, setServer] = useState(s.server), [email, setEmail] = useState(''), [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false), [sentTo, setSentTo] = useState<string | null>(null);
  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await work(); setPassword(''); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const clear = () => Alert.alert('Clear this phone?', waiting ? `${waiting} changes have not been synced and will be lost.` : 'Your projects stay in your account.', [
    { text: 'Cancel', style: 'cancel' }, { text: 'Clear', style: 'destructive', onPress: () => void run(clearPhone) }]);
  if (s.email) return (
    <Page>
      <Card>
        <H2>{s.email}</H2>
        <Body muted>{s.server}</Body>
        <Body>{waiting ? `${waiting} changes are waiting to sync.` : 'Everything on this phone is synced.'}</Body>
        {s.message && <Body bad>{s.message}</Body>}
        <Button title="Sync now" kind="primary" disabled={s.status === 'syncing'} onPress={() => void syncNow()} />
        <Button title="Sign out" onPress={clear} />
      </Card>
      <Card>
        <H2>Delete account</H2>
        <Body>Removes your account and every project from the server and this phone for good.</Body>
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
        {error && <Body bad>{error}</Body>}
        <Button title="Delete my account" disabled={!password || busy} onPress={() => Alert.alert('Delete your account?', 'This cannot be undone.', [
          { text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => void run(() => deleteAccount(password)) }])} />
      </Card>
    </Page>
  );
  return (
    <Page>
      <Body>Sign in to back up your projects and open them in the web app. You can keep measuring without an account.</Body>
      {s.message && <Body bad>{s.message}</Body>}
      {sentTo && <Notice><H2>Check your email</H2><Body>{`We sent a link to ${sentTo}. Open it, enter your password there, then come back and sign in.`}</Body></Notice>}
      <Card>
        <Field label="Server address" value={server} onChangeText={setServer} placeholder="https://measure.example.com" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
        <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" />
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" />
        {error && <Body bad>{error}</Body>}
        <Button title="Sign in" kind="primary" disabled={busy || !email || !password} onPress={() => void run(async () => { await signIn('login', server, email, password); setSentTo(null); })} />
        <Button title="Create account" disabled={busy || !email || !password} onPress={() => void run(async () => { if (!(await signIn('signup', server, email, password))) setSentTo(email.trim()); })} />
        <Button title="Forgot password" kind="link" onPress={() => { const url = cleanServer(server); if (url) void Linking.openURL(`${url}/forgot`); else setError('Enter the server address first.'); }} />
        <Body muted>New passwords need at least 10 characters.</Body>
      </Card>
      {holdsData() && <Button title="Clear this phone" onPress={clear} />}
    </Page>
  );
}
