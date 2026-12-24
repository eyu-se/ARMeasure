import type { ReactNode, Ref } from 'react';
import type { Drawing } from '../../shared/src/drawing.ts';

const colors = { ink: '#16202b', dim: '#b93a0a', muted: '#4a5764', paper: '#ffffff', glass: '#dce1e4' };

/** Paints a shared drawing as SVG. Children are drawn on top, in the same coordinates. */
export function Sheet({ drawing, label, children, className, svgRef, pad = 6 }: {
  drawing: Drawing; label: string; children?: ReactNode; className?: string; svgRef?: Ref<SVGSVGElement>; pad?: number;
}) {
  const { box } = drawing;
  return (
    <svg ref={svgRef} className={className} role="group" aria-label={label} xmlns="http://www.w3.org/2000/svg"
      viewBox={`${box.x - pad} ${box.y - pad} ${box.w + 2 * pad} ${box.h + 2 * pad}`} fontFamily="system-ui, 'Noto Sans', 'Noto Sans Ethiopic', sans-serif">
      {drawing.shapes.map((s, i) => s.k === 'line' ? (
        <path key={i} d={`M${s.pts.map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join('L')}${s.closed ? 'Z' : ''}`} stroke={colors[s.ink]} strokeWidth={s.w}
          fill={s.fill ? colors[s.fill] : 'none'} strokeDasharray={s.dash ? `${s.w * 5} ${s.w * 4}` : undefined} strokeLinejoin="miter" />
      ) : s.k === 'text' ? (
        <text key={i} transform={`translate(${s.x} ${s.y}) rotate(${(s.angle * 180) / Math.PI})`} dy="0.35em" fontSize={s.size} fontWeight={s.bold ? 700 : 500} textAnchor={s.anchor} fill={colors[s.ink]}>{s.s}</text>
      ) : (
        <g key={i}><circle cx={s.x} cy={s.y} r={s.r} fill={colors.dim} /><text x={s.x} y={s.y} dy="0.35em" fontSize={s.r * 1.2} fontWeight={700} textAnchor="middle" fill="#fff">{s.s}</text></g>
      ))}
      {children}
    </svg>
  );
}
