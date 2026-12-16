import React from 'react';

export interface MeasurementRow {
  label: string;
  theoretical?: string;
  measured: string;
  note?: string;
}

interface MeasurementsPanelProps {
  title: string;
  rows: MeasurementRow[];
  showTheoreticalColumn?: boolean;
}

export const MeasurementsPanel: React.FC<MeasurementsPanelProps> = ({
  title,
  rows,
  showTheoreticalColumn = false,
}) => {
  return (
    <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4">
      <h3 className="text-sm font-semibold text-slate-900 mb-3">{title}</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500 text-left">
              <th className="py-1.5 pr-3 font-medium">Metric</th>
              {showTheoreticalColumn && (
                <th className="py-1.5 px-3 font-medium text-right">Theoretical</th>
              )}
              <th className="py-1.5 pl-3 font-medium text-right">Measured / Sampled</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr key={row.label} className="hover:bg-slate-50/70">
                <td className="py-2 pr-3 text-slate-700">
                  <div className="font-medium">{row.label}</div>
                  {row.note && <div className="text-[11px] text-slate-400">{row.note}</div>}
                </td>
                {showTheoreticalColumn && (
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                    {row.theoretical ?? '—'}
                  </td>
                )}
                <td className="py-2 pl-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                  {row.measured}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
