import { Clock, Info, Radio, Sparkles } from 'lucide-react';
import type { ProvenanceType } from '@ztransit/shared';

interface Props {
  provenance: ProvenanceType;
  ageSeconds?: number;
  className?: string;
}

const STYLES: Record<
  ProvenanceType,
  { label: string; bg: string; text: string; border: string; title: string }
> = {
  scheduled: {
    label: 'Scheduled',
    bg: 'bg-blue-50',
    text: 'text-blue-700',
    border: 'border-blue-200',
    title: 'Based on verified static GTFS timetable',
  },
  estimated: {
    label: 'Estimated',
    bg: 'bg-amber-50',
    text: 'text-amber-800',
    border: 'border-amber-200',
    title: 'Estimated using street-detour / speed profile (not live GPS)',
  },
  live: {
    label: 'Live',
    bg: 'bg-emerald-50',
    text: 'text-emerald-700',
    border: 'border-emerald-200',
    title: 'Backed by genuine real-time vehicle telemetry',
  },
  unavailable: {
    label: 'Live Unavailable',
    bg: 'bg-slate-100',
    text: 'text-slate-600',
    border: 'border-slate-300',
    title: 'No genuine real-time GPS feed available for this route',
  },
};

export function ProvenanceBadge({ provenance, ageSeconds, className = '' }: Props) {
  const s = STYLES[provenance];
  return (
    <span
      title={s.title}
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${s.bg} ${s.text} ${s.border} ${className}`}
    >
      {provenance === 'scheduled' && <Clock className="h-3 w-3" aria-hidden="true" />}
      {provenance === 'estimated' && <Sparkles className="h-3 w-3" aria-hidden="true" />}
      {provenance === 'live' && <Radio className="h-3 w-3" aria-hidden="true" />}
      {provenance === 'unavailable' && <Info className="h-3 w-3" aria-hidden="true" />}
      <span>
        {s.label}
        {provenance === 'live' && ageSeconds !== undefined ? ` (${ageSeconds}s ago)` : ''}
      </span>
    </span>
  );
}
