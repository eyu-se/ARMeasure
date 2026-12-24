import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type PressableProps } from 'react-native';
import Svg, { Circle, Path, Text as SvgText } from 'react-native-svg';
import { type P2 } from './geometry';

export const color = {
  ink: '#16202B', muted: '#4A5764', line: '#C3CBD3', edge: '#8794A1', ground: '#F3F5F7', card: '#FFFFFF',
  accent: '#B93A0A', good: '#1B5E8C', bad: '#A3260B',
};

type ButtonProps = PressableProps & { title: string; kind?: 'primary' | 'plain' | 'dark'; grow?: boolean };

export function Button({ title, kind = 'plain', grow, disabled, ...rest }: ButtonProps) {
  const box = kind === 'primary' ? s.primary : kind === 'dark' ? s.dark : s.plain;
  return (
    <Pressable accessibilityRole="button" disabled={disabled}
      style={({ pressed }) => [s.button, box, grow && { flex: 1 }, pressed && { opacity: 0.75 }, disabled && { opacity: 0.4 }]} {...rest}>
      <Text style={[s.buttonText, { color: kind === 'plain' ? color.ink : '#FFFFFF' }]}>{title}</Text>
    </Pressable>
  );
}

export const Card = ({ children }: { children: ReactNode }) => <View style={s.card}>{children}</View>;
export const H1 = ({ children }: { children: ReactNode }) => <Text accessibilityRole="header" style={s.h1}>{children}</Text>;
export const H2 = ({ children }: { children: ReactNode }) => <Text accessibilityRole="header" style={s.h2}>{children}</Text>;
export const Body = ({ children, muted }: { children: ReactNode; muted?: boolean }) => (
  <Text style={[s.body, muted && { color: color.muted }]}>{children}</Text>
);

export function Row({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <View style={s.row}>
      <Text style={[s.body, { flexShrink: 1 }]}>{label}</Text>
      <Text style={[s.body, { fontWeight: '700', color: tone ?? color.ink }]}>{value}</Text>
    </View>
  );
}

/** Low-detail plan with numbered corners and a length on every wall. */
export function Plan({ corners, lengths, height = 280 }: { corners: P2[]; lengths: number[]; height?: number }) {
  const W = 340;
  const pad = 46;
  const xs = corners.map((c) => c[0]);
  const zs = corners.map((c) => c[1]);
  const minX = Math.min(...xs), minZ = Math.min(...zs);
  const w = Math.max(...xs) - minX || 1, h = Math.max(...zs) - minZ || 1;
  const k = Math.min((W - 2 * pad) / w, (height - 2 * pad) / h);
  const ox = (W - w * k) / 2, oz = (height - h * k) / 2;
  const pts = corners.map(([x, z]) => [ox + (x - minX) * k, oz + (z - minZ) * k] as P2);
  // Which way round the corners go decides which side of each wall is outside.
  let turn = 0;
  pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]; turn += a[0] * b[1] - b[0] * a[1]; });
  const side = turn > 0 ? 1 : -1;
  return (
    <Svg width="100%" height={height} viewBox={`0 0 ${W} ${height}`} accessibilityLabel="Plan of the room with wall lengths">
      <Path d={`M${pts.map((p) => p.join(' ')).join('L')}Z`} fill="#FFFFFF" stroke={color.ink} strokeWidth={4} strokeLinejoin="miter" />
      {pts.map((a, i) => {
        const b = pts[(i + 1) % pts.length];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const nx = ((b[1] - a[1]) / l) * side, nz = (-(b[0] - a[0]) / l) * side;
        return (
          <SvgText key={i} x={(a[0] + b[0]) / 2 + nx * 21} y={(a[1] + b[1]) / 2 + nz * 14 + 4} fontSize={13} fontWeight="700"
            fill={color.ink} textAnchor="middle">{lengths[i].toFixed(2)}</SvgText>
        );
      })}
      {pts.map((p, i) => <Circle key={`d${i}`} cx={p[0]} cy={p[1]} r={9} fill={color.accent} />)}
      {pts.map((p, i) => (
        <SvgText key={`n${i}`} x={p[0]} y={p[1] + 4} fontSize={11} fontWeight="700" fill="#FFFFFF" textAnchor="middle">{i + 1}</SvgText>
      ))}
    </Svg>
  );
}

const s = StyleSheet.create({
  button: { minHeight: 50, paddingHorizontal: 16, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  primary: { backgroundColor: color.accent },
  dark: { backgroundColor: color.ink },
  plain: { backgroundColor: color.card, borderWidth: 1, borderColor: color.edge },
  buttonText: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  card: { backgroundColor: color.card, borderWidth: 1, borderColor: color.line, borderRadius: 6, padding: 16, gap: 10 },
  h1: { fontSize: 26, fontWeight: '700', color: color.ink },
  h2: { fontSize: 18, fontWeight: '700', color: color.ink },
  body: { fontSize: 16, lineHeight: 23, color: color.ink },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
});
