import React, { useState } from 'react';
import { ArrowRight, BookOpen, FlaskConical } from 'lucide-react';
import { GUIDED_EXPERIMENTS, THEORY_SECTIONS } from '../data/experiments';
import type { GuidedExperiment } from '../types/signal';

interface TheoryPageProps {
  onLaunchExperiment: (exp: GuidedExperiment) => void;
  activeTab?: 'experiments' | 'theory';
  onTabChange?: (tab: 'experiments' | 'theory') => void;
}

export const TheoryPage: React.FC<TheoryPageProps> = ({
  onLaunchExperiment,
  activeTab,
  onTabChange,
}) => {
  const [internalTab, setInternalTab] = useState<'experiments' | 'theory'>('experiments');
  const tab = activeTab ?? internalTab;
  const setTab = (next: 'experiments' | 'theory') => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Theory & Guided Laboratory Manual</h1>
          <p className="text-xs text-slate-500">
            ECEG-3174 Core Equations · {GUIDED_EXPERIMENTS.length} Interactive Experiments with
            One-Click Parameter Presets
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
          <button
            type="button"
            onClick={() => setTab('experiments')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
              tab === 'experiments' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            Guided Experiments ({GUIDED_EXPERIMENTS.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('theory')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
              tab === 'theory' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Theory Reference ({THEORY_SECTIONS.length})
          </button>
        </div>
      </div>

      {tab === 'experiments' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {GUIDED_EXPERIMENTS.map((exp) => (
            <div
              key={exp.id}
              className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-mono text-sky-700 font-medium">{exp.number}</div>
                    <h2 className="text-base font-semibold text-slate-900 mt-0.5">{exp.title}</h2>
                  </div>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">{exp.objective}</p>

                <div className="text-[11px] font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5">
                  {exp.parametersSummary}
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-800 mb-1">Procedure</h3>
                  <ol className="list-decimal list-inside space-y-1 text-xs text-slate-600">
                    {exp.instructions.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-800 mb-1">
                    Expected Observations
                  </h3>
                  <ul className="list-disc list-inside space-y-1 text-xs text-slate-600">
                    {exp.expectedObservations.map((obs, i) => (
                      <li key={i}>{obs}</li>
                    ))}
                  </ul>
                </div>

                <div className="text-xs text-slate-700 pt-2 border-t border-slate-100">
                  <strong className="text-slate-900">Conclusion:</strong> {exp.conclusion}
                </div>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => onLaunchExperiment(exp)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white rounded-md transition-colors"
                >
                  Open in Lab with Preset
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {THEORY_SECTIONS.map((sec) => (
            <div key={sec.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h2 className="text-base font-semibold text-slate-900">{sec.title}</h2>
              <p className="text-xs text-slate-600 leading-relaxed">{sec.summary}</p>

              <div className="space-y-1.5">
                {sec.equations.map((eq) => (
                  <div
                    key={eq.label}
                    className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded px-3 py-2 text-xs"
                  >
                    <span className="font-medium text-slate-700">{eq.label}</span>
                    <code className="font-mono text-sky-800 font-medium">{eq.formula}</code>
                  </div>
                ))}
              </div>

              <ul className="list-disc list-inside space-y-1 text-xs text-slate-600 pt-1">
                {sec.keyPoints.map((pt, idx) => (
                  <li key={idx}>{pt}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
