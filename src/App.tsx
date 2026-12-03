import { useState } from 'react';
import {
  Activity,
  BookOpen,
  GitCompare,
  LayoutDashboard,
  Menu,
  Radio,
  Sliders,
  Waves,
  Workflow,
  X,
} from 'lucide-react';
import { AmLabPage, type AmLabPreset } from './pages/AmLabPage';
import { ChannelLabPage } from './pages/ChannelLabPage';
import { ComparePage, type ComparePreset } from './pages/ComparePage';
import { DashboardPage, type NavPageId } from './pages/DashboardPage';
import { FmLabPage, type FmLabPreset } from './pages/FmLabPage';
import { PmLabPage, type PmLabPreset } from './pages/PmLabPage';
import { SignalLabPage, type SignalLabPreset } from './pages/SignalLabPage';
import { SystemSimPage, type SystemSimPreset } from './pages/SystemSimPage';
import { TheoryPage } from './pages/TheoryPage';
import type { GuidedExperiment } from './types/signal';

const SIDEBAR_ITEMS: {
  id: NavPageId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'signal_lab', label: 'Signal Processing Lab', icon: Waves },
  { id: 'am_lab', label: 'AM Modulation', icon: Radio },
  { id: 'fm_lab', label: 'FM Modulation', icon: Activity },
  { id: 'pm_lab', label: 'PM Modulation', icon: Activity },
  { id: 'channel_lab', label: 'Channel & Noise', icon: Sliders },
  { id: 'system_sim', label: 'End-to-End System', icon: Workflow },
  { id: 'compare', label: 'AM vs FM Compare', icon: GitCompare },
  { id: 'theory', label: 'Theory & Experiments', icon: BookOpen },
];

export default function App() {
  const [activePage, setActivePage] = useState<NavPageId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [signalPreset, setSignalPreset] = useState<SignalLabPreset | null>(null);
  const [amPreset, setAmPreset] = useState<AmLabPreset | null>(null);
  const [fmPreset, setFmPreset] = useState<FmLabPreset | null>(null);
  const [pmPreset, setPmPreset] = useState<PmLabPreset | null>(null);
  const [systemPreset, setSystemPreset] = useState<SystemSimPreset | null>(null);
  const [comparePreset, setComparePreset] = useState<ComparePreset | null>(null);

  const handleNavigate = (page: NavPageId) => {
    setActivePage(page);
    setMobileMenuOpen(false);
  };

  const handleLaunchExperiment = (exp: GuidedExperiment) => {
    const cfg = exp.presetConfig;
    switch (exp.moduleTarget) {
      case 'signal_lab':
        setSignalPreset({ ...(cfg as SignalLabPreset) });
        break;
      case 'am_lab':
        setAmPreset({ ...(cfg as AmLabPreset) });
        break;
      case 'fm_lab':
        setFmPreset({ ...(cfg as FmLabPreset) });
        break;
      case 'pm_lab':
        setPmPreset({ ...(cfg as PmLabPreset) });
        break;
      case 'system_sim':
        setSystemPreset({ ...(cfg as SystemSimPreset) });
        break;
      case 'compare':
        setComparePreset({ ...(cfg as ComparePreset) });
        break;
      default:
        break;
    }
    setActivePage(exp.moduleTarget);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Navigation Bar: 3-zone contract */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 lg:px-6 h-14 flex items-center justify-between gap-8">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle navigation sidebar"
            className="lg:hidden p-1.5 rounded border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => handleNavigate('dashboard')}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            ECEG-3174 CommLab
          </button>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <button
            type="button"
            onClick={() => handleNavigate('signal_lab')}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
              activePage === 'signal_lab' ? 'text-sky-700 font-semibold' : ''
            }`}
          >
            Signal Lab
          </button>
          <button
            type="button"
            onClick={() => handleNavigate('am_lab')}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
              activePage === 'am_lab' ? 'text-sky-700 font-semibold' : ''
            }`}
          >
            AM Lab
          </button>
          <button
            type="button"
            onClick={() => handleNavigate('fm_lab')}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
              activePage === 'fm_lab' ? 'text-sky-700 font-semibold' : ''
            }`}
          >
            FM Lab
          </button>
          <button
            type="button"
            onClick={() => handleNavigate('pm_lab')}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
              activePage === 'pm_lab' ? 'text-sky-700 font-semibold' : ''
            }`}
          >
            PM Lab
          </button>
          <button
            type="button"
            onClick={() => handleNavigate('compare')}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
              activePage === 'compare' ? 'text-sky-700 font-semibold' : ''
            }`}
          >
            AM vs FM
          </button>
          <button
            type="button"
            onClick={() => handleNavigate('theory')}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
              activePage === 'theory' ? 'text-sky-700 font-semibold' : ''
            }`}
          >
            Experiments
          </button>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => handleNavigate('system_sim')}
            className="px-3.5 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            End-to-End Link
          </button>
        </div>
      </header>

      <div className="flex-1 flex relative">
        {/* Sidebar */}
        <aside
          className={`${
            mobileMenuOpen ? 'block fixed inset-y-14 left-0 z-20' : 'hidden'
          } lg:block w-60 shrink-0 bg-white border-r border-slate-200 p-3 space-y-1`}
        >
          <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
            Laboratory Modules
          </div>
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-md transition-colors text-left whitespace-nowrap ${
                  active
                    ? 'bg-sky-50 text-sky-800 border border-sky-200'
                    : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-sky-600' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 min-w-0 p-4 lg:p-6 max-w-[1440px]">
          {activePage === 'dashboard' && <DashboardPage onNavigate={handleNavigate} />}
          {activePage === 'signal_lab' && <SignalLabPage preset={signalPreset} />}
          {activePage === 'am_lab' && <AmLabPage preset={amPreset} />}
          {activePage === 'fm_lab' && <FmLabPage preset={fmPreset} />}
          {activePage === 'pm_lab' && <PmLabPage preset={pmPreset} />}
          {activePage === 'channel_lab' && <ChannelLabPage />}
          {activePage === 'system_sim' && <SystemSimPage preset={systemPreset} />}
          {activePage === 'compare' && <ComparePage preset={comparePreset} />}
          {activePage === 'theory' && <TheoryPage onLaunchExperiment={handleLaunchExperiment} />}
        </main>
      </div>
    </div>
  );
}
