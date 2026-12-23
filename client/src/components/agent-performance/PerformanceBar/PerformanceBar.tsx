import { s } from './styles';

interface PerformanceBarProps { label: string; value: number; max: number; suffix: string }
export function PerformanceBar({ label, value, max, suffix }: PerformanceBarProps) {
  return <div style={s.root}>
    <div style={s.heading}><span title={label} style={s.label}>{label}</span><span className="mono tnum">{suffix}</span></div>
    <div style={s.track}><div style={{ ...s.bar, width: `${value / max * 100}%` }} /></div>
  </div>;
}
