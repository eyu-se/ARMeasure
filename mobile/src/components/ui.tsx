import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type PressableProps, type TextInputProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';
import { formatLength, parseLength, type Drawing, type Unit } from '../../../shared/src/index.ts';

export const color = {
  ink: '#16202B', muted: '#4A5764', line: '#C3CBD3', edge: '#8794A1', ground: '#F3F5F7', card: '#FFFFFF', accent: '#B93A0A', bad: '#A3260B',
};

type ButtonProps = Omit<PressableProps, 'style'> & { title: string; kind?: 'primary' | 'plain' | 'link'; grow?: boolean; on?: boolean };
export function Button({ title, kind = 'plain', grow, on, disabled, ...rest }: ButtonProps) {
  const dark = kind === 'primary' || on;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled, selected: on }} disabled={disabled}
      style={({ pressed }) => [s.button, kind === 'primary' ? s.primary : on ? s.on : kind === 'link' ? s.link : s.plain, grow && { flexGrow: 1 }, pressed && { opacity: 0.75 }, disabled && { opacity: 0.4 }]} {...rest}>
      <Text style={[s.buttonText, { color: dark ? '#FFFFFF' : kind === 'link' ? color.accent : color.ink }, kind === 'link' && { textDecorationLine: 'underline' }]}>{title}</Text>
    </Pressable>
  );
}

export function Page({ children }: { children: ReactNode }) {
  const i = useSafeAreaInsets();
  return (
    <ScrollView style={{ backgroundColor: color.ground }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
      contentContainerStyle={{ padding: 16, paddingBottom: i.bottom + 32, gap: 14 }}>{children}</ScrollView>
  );
}
export const Card = ({ children }: { children: ReactNode }) => <View style={s.card}>{children}</View>;
export const Notice = ({ children }: { children: ReactNode }) => <View style={[s.card, s.notice]}>{children}</View>;
export const Buttons = ({ children }: { children: ReactNode }) => <View style={s.buttons}>{children}</View>;
export const H1 = ({ children }: { children: ReactNode }) => <Text accessibilityRole="header" style={s.h1}>{children}</Text>;
export const H2 = ({ children }: { children: ReactNode }) => <Text accessibilityRole="header" style={s.h2}>{children}</Text>;
export const Body = ({ children, muted, bad }: { children: ReactNode; muted?: boolean; bad?: boolean }) => (
  <Text accessibilityLiveRegion={bad ? 'assertive' : 'none'} style={[s.body, muted && { color: color.muted }, bad && { color: color.bad, fontWeight: '600' }]}>{children}</Text>
);
export function Row({ label, value }: { label: string; value: string }) {
  return <View style={s.row}><Text style={[s.body, { flexShrink: 1 }]}>{label}</Text><Text style={[s.body, { fontWeight: '700' }]}>{value}</Text></View>;
}
export function Item({ title, detail, onPress }: { title: string; detail: string; onPress?: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.card, { gap: 2 }, pressed && { opacity: 0.75 }]}>
      <Text style={s.name}>{title}</Text><Body muted>{detail}</Body>
    </Pressable>
  );
}
export function Field({ label, ...rest }: TextInputProps & { label: string }) {
  return <View style={{ gap: 4 }}><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} placeholderTextColor={color.muted} {...rest} style={s.input} /></View>;
}

/** Saves when the user leaves the box, and only if the length makes sense. */
export function LengthField({ label, metres, unit, onSave }: { label: string; metres: number; unit: Unit; onSave: (m: number) => void }) {
  const shown = formatLength(metres, unit), [text, setText] = useState(shown), [bad, setBad] = useState(false);
  useEffect(() => { setText(shown); setBad(false); }, [shown]);
  const save = () => {
    if (text === shown) return setBad(false);
    const m = parseLength(text, unit);
    setBad(m === null);
    if (m !== null) onSave(m);
  };
  return (
    <View style={{ gap: 4 }}>
      <Field label={unit === 'ft' ? label : `${label} (${unit})`} value={text} onChangeText={setText} onEndEditing={save} onBlur={save} selectTextOnFocus keyboardType={unit === 'ft' ? 'default' : 'decimal-pad'} />
      {bad && <Body bad>{`Enter a length, such as ${unit === 'ft' ? `9' 6"` : unit === 'cm' ? '425' : '4.25'}.`}</Body>}
    </View>
  );
}

const inks = { ink: color.ink, dim: color.accent, muted: color.muted, paper: '#FFFFFF', glass: '#DCE1E4' };
/** Paints a shared drawing. */
export function Sheet({ drawing, height, label }: { drawing: Drawing; height: number; label: string }) {
  const { box } = drawing;
  return (
    <Svg width="100%" height={height} viewBox={`${box.x - 4} ${box.y - 4} ${box.w + 8} ${box.h + 8}`} accessibilityLabel={label}>
      {drawing.shapes.map((q, i) => q.k === 'line' ? (
        <Path key={i} d={`M${q.pts.map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join('L')}${q.closed ? 'Z' : ''}`} stroke={inks[q.ink]} strokeWidth={q.w} fill={q.fill ? inks[q.fill] : 'none'} strokeDasharray={q.dash ? [q.w * 5, q.w * 4] : undefined} />
      ) : q.k === 'text' ? (
        <SvgText key={i} transform={`translate(${q.x} ${q.y}) rotate(${(q.angle * 180) / Math.PI})`} y={q.size * 0.35} fontSize={q.size} fontWeight={q.bold ? '700' : '500'} textAnchor={q.anchor} fill={inks[q.ink]}>{q.s}</SvgText>
      ) : (
        <G key={i}><Circle cx={q.x} cy={q.y} r={q.r} fill={inks.dim} /><SvgText x={q.x} y={q.y + q.r * 0.42} fontSize={q.r * 1.2} fontWeight="700" textAnchor="middle" fill="#FFFFFF">{q.s}</SvgText></G>
      ))}
    </Svg>
  );
}

const s = StyleSheet.create({
  button: { minHeight: 50, paddingHorizontal: 14, borderRadius: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent' },
  primary: { backgroundColor: color.accent }, plain: { backgroundColor: color.card, borderColor: color.edge }, on: { backgroundColor: color.ink }, link: {},
  buttonText: { fontSize: 16, fontWeight: '600', textAlign: 'center' }, buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: { backgroundColor: color.card, borderWidth: 1, borderColor: color.line, borderRadius: 6, padding: 16, gap: 10 }, notice: { backgroundColor: '#FFF4EE', borderColor: '#E3A88E' },
  h1: { fontSize: 26, fontWeight: '700', color: color.ink }, h2: { fontSize: 18, fontWeight: '700', color: color.ink }, body: { fontSize: 16, lineHeight: 23, color: color.ink },
  name: { fontSize: 17, fontWeight: '700', color: color.ink }, label: { fontSize: 14, fontWeight: '600', color: color.ink }, row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  input: { minHeight: 50, borderWidth: 1, borderColor: color.edge, borderRadius: 6, paddingHorizontal: 14, fontSize: 17, color: color.ink, backgroundColor: '#FFFFFF' },
});
