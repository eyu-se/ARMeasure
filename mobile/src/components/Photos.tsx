import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync, type ImagePickerAsset } from 'expo-image-picker';
import { useState } from 'react';
import { Image, Linking, Modal, Pressable, StyleSheet, View } from 'react-native';
import { MAX_PHOTOS } from '../../../shared/src/index.ts';
import { photoSource, storePhoto, useStore } from '../lib/store';
import { Body, Button, Buttons, color } from './ui';

export function Photos({ ids = [], of, onChange }: { ids?: string[]; of: string; onChange: (ids: string[]) => void }) {
  useStore(); // draws again when a sync has moved photos
  const [note, setNote] = useState<string | null>(null), [blocked, setBlocked] = useState(false), [open, setOpen] = useState<string | null>(null), [missing, setMissing] = useState<string[]>([]);
  const add = async (from: 'camera' | 'library') => {
    setNote(null);
    try {
      if (from === 'camera' && !(await requestCameraPermissionsAsync()).granted) { setBlocked(true); return setNote('The camera is blocked. Allow it in the phone settings.'); }
      setBlocked(false);
      const r = from === 'camera' ? await launchCameraAsync({ mediaTypes: ['images'], quality: 1 }) : await launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsMultipleSelection: true, selectionLimit: MAX_PHOTOS - ids.length });
      const picked: ImagePickerAsset[] = r.assets ?? [], added: string[] = [];
      for (const p of picked.slice(0, MAX_PHOTOS - ids.length)) {
        // Smaller, and written out again, which also removes the location a camera may have stored in it.
        const long = Math.max(p.width, p.height), small = await manipulateAsync(p.uri, long > 1600 ? [{ resize: p.width >= p.height ? { width: 1600 } : { height: 1600 } }] : [], { compress: 0.8, format: SaveFormat.JPEG });
        added.push(storePhoto(small.uri));
      }
      if (added.length) onChange([...ids, ...added]);
    } catch (e) { setNote(`The photo could not be added. ${String(e)}`); }
  };
  const full = ids.length >= MAX_PHOTOS;
  return (
    <>
      {ids.length > 0 && <View style={s.grid}>
        {ids.map((id, i) => {
          const source = photoSource(id);
          return source && !missing.includes(id)
            ? <Pressable key={id} accessibilityRole="button" accessibilityLabel={`Open photo ${i + 1} of ${of}`} onPress={() => setOpen(id)}><Image source={source} style={s.small} onError={() => setMissing([...missing, id])} /></Pressable>
            : <View key={id} style={[s.small, s.gone]}><Body muted>Not here yet</Body></View>;
        })}
      </View>}
      <Buttons>
        <Button title="Take photo" accessibilityLabel={`Take a photo of ${of}`} grow disabled={full} onPress={() => void add('camera')} />
        <Button title="Choose photo" accessibilityLabel={`Choose photos of ${of}`} grow disabled={full} onPress={() => void add('library')} />
      </Buttons>
      {note && <Body bad>{note}</Body>}
      {blocked && <Button title="Open settings" onPress={() => void Linking.openSettings()} />}
      <Modal visible={open !== null} animationType="fade" onRequestClose={() => setOpen(null)}>
        <View style={s.viewer}>
          {open !== null && <Image source={photoSource(open) ?? {}} style={{ flex: 1 }} resizeMode="contain" accessibilityLabel={`Photo of ${of}`} />}
          <Buttons>
            <Button title="Remove photo" grow onPress={() => { onChange(ids.filter((x) => x !== open)); setOpen(null); }} />
            <Button title="Close" kind="primary" grow onPress={() => setOpen(null)} />
          </Buttons>
        </View>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  small: { width: 96, height: 96, borderRadius: 6, borderWidth: 1, borderColor: color.line }, gone: { alignItems: 'center', justifyContent: 'center', padding: 6 },
  viewer: { flex: 1, backgroundColor: color.ink, padding: 16, paddingTop: 56, paddingBottom: 40, gap: 16 },
});
