import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calculator,
  FlaskConical,
  Lightbulb,
  Search,
} from 'lucide-react';
import {
  GUIDED_EXPERIMENTS,
  THEORY_SECTIONS,
  type TheoryChapterTag,
} from '../data/experiments';
import type { NavPageId } from './DashboardPage';
import type { GuidedExperiment } from '../types/signal';

interface TheoryPageProps {
  onLaunchExperiment: (exp: GuidedExperiment) => void;
  onNavigate?: (page: NavPageId) => void;
  activeTab?: 'experiments' | 'theory';
  onTabChange?: (tab: 'experiments' | 'theory') => void;
}

const CHAPTER_FILTERS: { id: 'all' | TheoryChapterTag; label: string }[] = [
  { id: 'all', label: 'All Chapters' },
  { id: 'Ch. 1–2 · Signals & Spectra', label: 'Ch. 1–2 · Signals' },
  { id: 'Ch. 3 · Analog Modulation', label: 'Ch. 3 · Analog Mod' },
  { id: 'Ch. 4 · Receivers & Noise', label: 'Ch. 4 · Receivers' },
  { id: 'Ch. 5 · Digital & OFDM', label: 'Ch. 5 · Digital' },
  { id: 'Ch. 6 · Digital Reception', label: 'Ch. 6 · Reception' },
];

export const TheoryPage: React.FC<TheoryPageProps> = ({
  onLaunchExperiment,
  onNavigate,
  activeTab,
  onTabChange,
}) => {
  const [internalTab, setInternalTab] = useState<'experiments' | 'theory'>('experiments');
  const [chapterFilter, setChapterFilter] = useState<'all' | TheoryChapterTag>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const tab = activeTab ?? internalTab;
  const setTab = (next: 'experiments' | 'theory') => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredSections = useMemo(() => {
    return THEORY_SECTIONS.filter((sec) => {
      if (chapterFilter !== 'all' && sec.chapterTag !== chapterFilter) return false;
      if (!normalizedQuery) return true;
      const haystack = [
        sec.title,
        sec.summary,
        sec.intuition,
        sec.workedExample.problem,
        sec.workedExample.solution,
        ...sec.equations.map((e) => `${e.label} ${e.formula} ${e.note ?? ''}`),
        ...sec.keyPoints,
        ...sec.commonPitfalls,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [chapterFilter, normalizedQuery]);

  const filteredExperiments = useMemo(() => {
    if (!normalizedQuery) return GUIDED_EXPERIMENTS;
    return GUIDED_EXPERIMENTS.filter((exp) => {
      const haystack = [
        exp.number,
        exp.title,
        exp.objective,
        exp.parametersSummary,
        exp.conclusion,
        ...exp.instructions,
        ...exp.expectedObservations,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [normalizedQuery]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-3 sm:px-4 py-3">
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-bold text-slate-900">Theory &amp; Guided Laboratory Manual</h1>
          <p className="text-xs text-slate-500">
            ECEG-3174 Core Equations, Physical Intuition, Worked Examples &amp;{' '}
            {GUIDED_EXPERIMENTS.length} Interactive Experiments
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
          <button
            type="button"
            onClick={() => setTab('experiments')}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              tab === 'experiments' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            Guided Experiments ({GUIDED_EXPERIMENTS.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('theory')}
            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              tab === 'theory' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Theory Reference ({THEORY_SECTIONS.length})
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-4 py-2.5">
        {tab === 'theory' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {CHAPTER_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setChapterFilter(f.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors ${
                  chapterFilter === f.id
                    ? 'bg-sky-600 text-white border-sky-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        ) : (
          <div className="text-xs text-slate-600">
            Select any guided lab below to pre-load its parameters directly inside the simulator.
          </div>
        )}

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              tab === 'theory'
                ? 'Search equations, Friis, Carson, PCM...'
                : 'Search experiments...'
            }
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-sky-500"
          />
        </div>
      </div>

      {tab === 'experiments' ? (
        filteredExperiments.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
            No guided experiments match &ldquo;{searchQuery}&rdquo;.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredExperiments.map((exp) => (
              <div
                key={exp.id}
                className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono text-sky-700 font-medium">
                        {exp.number}
                      </div>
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
        )
      ) : filteredSections.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
          No theory sections match your current filter or search query.
        </div>
      ) : (
        <div className="space-y-4">
          {filteredSections.map((sec) => (
            <section
              key={sec.id}
              className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="space-y-1 max-w-3xl">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-sky-700 font-semibold">
                    {sec.chapterTag}
                  </div>
                  <h2 className="text-base font-bold text-slate-900">{sec.title}</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">{sec.summary}</p>
                </div>

                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate(sec.relatedLab.target)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded-md transition-colors shrink-0"
                  >
                    {sec.relatedLab.label}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Physical Intuition */}
              <div className="bg-sky-50/60 border border-sky-200/80 rounded-md p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-900">
                  <Lightbulb className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                  <span>Physical &amp; Engineering Intuition</span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">{sec.intuition}</p>
              </div>

              {/* Core Equations */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-800 uppercase tracking-wider">
                  Core Equations &amp; Conditions
                </h3>
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5">
                  {sec.equations.map((eq) => (
                    <div
                      key={eq.label}
                      className="bg-slate-50 border border-slate-200 rounded-md px-3 py-2.5 space-y-1"
                    >
                      <div className="text-[11px] font-semibold text-slate-700">{eq.label}</div>
                      <code className="block font-mono text-xs text-sky-800 font-medium break-words">
                        {eq.formula}
                      </code>
                      {eq.note && (
                        <div className="text-[11px] text-slate-500 leading-snug">{eq.note}</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Worked Example + Key Takeaways & Pitfalls */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1">
                <div className="lg:col-span-5 bg-emerald-50/50 border border-emerald-200 rounded-md p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-900">
                    <Calculator className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>Worked Numerical Example</span>
                  </div>
                  <p className="text-xs text-slate-800 font-medium leading-relaxed">
                    {sec.workedExample.problem}
                  </p>
                  <div className="text-xs text-slate-700 leading-relaxed border-t border-emerald-200/70 pt-2">
                    <strong className="text-emerald-900">Solution:</strong>{' '}
                    {sec.workedExample.solution}
                  </div>
                </div>

                <div className="lg:col-span-4 space-y-1.5">
                  <h3 className="text-xs font-semibold text-slate-800">Key Takeaways</h3>
                  <ul className="list-disc list-outside pl-4 space-y-1 text-xs text-slate-600 leading-relaxed">
                    {sec.keyPoints.map((pt, idx) => (
                      <li key={idx}>{pt}</li>
                    ))}
                  </ul>
                </div>

                <div className="lg:col-span-3 bg-amber-50/60 border border-amber-200 rounded-md p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>Common Pitfalls</span>
                  </div>
                  <ul className="list-disc list-outside pl-4 space-y-1 text-xs text-slate-700 leading-relaxed">
                    {sec.commonPitfalls.map((pitfall, idx) => (
                      <li key={idx}>{pitfall}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
