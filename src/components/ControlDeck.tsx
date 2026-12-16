import React from 'react';
import { AlertCircle, AlertTriangle, Info } from 'lucide-react';
import type { ValidationMessage } from '../types/signal';

interface SliderControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
  disabled?: boolean;
  hint?: string;
}

export const SliderControl: React.FC<SliderControlProps> = ({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
  disabled = false,
  hint,
}) => {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <label className="text-xs font-medium text-slate-700 min-w-0 leading-snug">{label}</label>
        <div className="flex items-center gap-1 shrink-0">
          <input
            type="number"
            value={Number.isFinite(value) ? value : 0}
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            onChange={(e) => {
              const parsed = parseFloat(e.target.value);
              if (!Number.isNaN(parsed)) onChange(parsed);
            }}
            className="w-16 sm:w-20 px-1.5 py-0.5 text-right text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded text-slate-900 focus:outline-none focus:border-sky-600"
          />
          <span className="text-[11px] font-mono text-slate-500 min-w-[22px]">{unit}</span>
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.min(max, Math.max(min, value))}
        disabled={disabled}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full lab-slider disabled:opacity-40"
      />
      {hint && <p className="text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
};

interface SelectControlProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  hint?: string;
}

export function SelectControl<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
}: SelectControlProps<T>) {
  return (
    <div className="space-y-1">
      <label className="block text-xs font-medium text-slate-700">{label}</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:border-sky-600"
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {hint && <p className="text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}

export const ValidationBanner: React.FC<{ messages: ValidationMessage[] }> = ({ messages }) => {
  if (messages.length === 0) return null;
  return (
    <div className="space-y-2">
      {messages.map((msg) => {
        const styles =
          msg.severity === 'error'
            ? 'bg-rose-50 border-rose-200 text-rose-800'
            : msg.severity === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : 'bg-sky-50 border-sky-200 text-sky-800';
        const Icon =
          msg.severity === 'error'
            ? AlertCircle
            : msg.severity === 'warning'
              ? AlertTriangle
              : Info;
        const label =
          msg.severity === 'error' ? 'Error' : msg.severity === 'warning' ? 'Warning' : 'Notice';

        return (
          <div
            key={msg.code + msg.message}
            className={`flex items-start gap-2.5 px-3 py-2 rounded-md border text-xs ${styles}`}
          >
            <Icon className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold mr-1.5">{label}:</span>
              <span>{msg.message}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
};
