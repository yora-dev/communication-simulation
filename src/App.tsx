import { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Binary,
  BookOpen,
  Cpu,
  Film,
  Gauge,
  GitCompare,
  HelpCircle,
  Layers,
  LayoutDashboard,
  Menu,
  Pause,
  Play,
  Radio,
  RadioReceiver,
  ShieldCheck,
  Sliders,
  Waves,
  Workflow,
} from 'lucide-react';
import { useGlobalWaveMotion } from './utils/waveMotion';
import { HelpModal } from './components/HelpModal';
import { AmLabPage, type AmLabPreset } from './pages/AmLabPage';
import { ChannelLabPage } from './pages/ChannelLabPage';
import { Chapter4Page } from './pages/Chapter4Page';
import { Chapter6Page } from './pages/Chapter6Page';
import { ComparePage, type ComparePreset } from './pages/ComparePage';
import { DashboardPage, type NavPageId } from './pages/DashboardPage';
import { DigitalModPage } from './pages/DigitalModPage';
import { FmLabPage, type FmLabPreset } from './pages/FmLabPage';
import { MediaCommPage } from './pages/MediaCommPage';
import { OfdmPage } from './pages/OfdmPage';
import { PmLabPage, type PmLabPreset } from './pages/PmLabPage';
import { PulseModPage } from './pages/PulseModPage';
import { SamplingCodingPage } from './pages/SamplingCodingPage';
import { SignalLabPage, type SignalLabPreset } from './pages/SignalLabPage';
import { SuperhetPage } from './pages/SuperhetPage';
import { SystemSimPage, type SystemSimPreset } from './pages/SystemSimPage';
import { TheoryPage } from './pages/TheoryPage';
import type { GuidedExperiment } from './types/signal';

const SIDEBAR_GROUPS: {
  groupLabel: string;
  items: {
    id: NavPageId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[];
}[] = [
  {
    groupLabel: 'Core & Analog (Ch. 1–3)',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'signal_lab', label: 'Signal Processing Lab', icon: Waves },
      { id: 'am_lab', label: 'AM Modulation', icon: Radio },
      { id: 'fm_lab', label: 'FM Modulation', icon: Activity },
      { id: 'pm_lab', label: 'PM Modulation', icon: Activity },
      { id: 'channel_lab', label: 'Channel & Noise', icon: Sliders },
      { id: 'system_sim', label: 'End-to-End System', icon: Workflow },
      { id: 'compare', label: 'AM vs FM Compare', icon: GitCompare },
      { id: 'media_lab', label: 'Audio & Video Lab', icon: Film },
    ],
  },
  {
    groupLabel: 'Receivers (Ch. 4)',
    items: [
      { id: 'superhet_lab', label: 'Superheterodyne Rx', icon: RadioReceiver },
      { id: 'chapter4_rx', label: 'Receiver & Link Budget', icon: ShieldCheck },
    ],
  },
  {
    groupLabel: 'Sampling & Digital (Ch. 5)',
    items: [
      { id: 'sampling_coding', label: 'Sampling, PCM & DM', icon: BarChart3 },
      { id: 'pulse_mod', label: 'Pulse Mod (PAM/PWM/PPM)', icon: Cpu },
      { id: 'digital_mod', label: 'Digital Mod (ASK–16QAM)', icon: Binary },
      { id: 'ofdm_lab', label: 'Introductory OFDM', icon: Layers },
    ],
  },
  {
    groupLabel: 'Digital Reception (Ch. 6)',
    items: [
      { id: 'chapter6_rx', label: 'Reception, BER & AMC', icon: Gauge },
    ],
  },
  {
    groupLabel: 'Reference',
    items: [{ id: 'theory', label: 'Theory & Experiments', icon: BookOpen }],
  },
];

export default function App() {
  const [activePage, setActivePage] = useState<NavPageId>('dashboard');
  const [theoryTab, setTheoryTab] = useState<'experiments' | 'theory'>('experiments');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [helpOpen, setHelpOpen] = useState(false);

  const [signalPreset, setSignalPreset] = useState<SignalLabPreset | null>(null);
  const [amPreset, setAmPreset] = useState<AmLabPreset | null>(null);
  const [fmPreset, setFmPreset] = useState<FmLabPreset | null>(null);
  const [pmPreset, setPmPreset] = useState<PmLabPreset | null>(null);
  const [systemPreset, setSystemPreset] = useState<SystemSimPreset | null>(null);
  const [comparePreset, setComparePreset] = useState<ComparePreset | null>(null);
  const { globalPlaying, speed, toggleGlobal, setSpeed } = useGlobalWaveMotion();

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 1024) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleNavigate = (page: NavPageId) => {
    setActivePage(page);
    setMobileMenuOpen(false);
  };

  const handleUseInSystemSim = (nextPreset: SystemSimPreset) => {
    setSystemPreset({ ...nextPreset });
    setActivePage('system_sim');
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
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col overflow-x-clip">
      {/* Top Navigation Bar: 3-zone contract */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-3 sm:px-4 lg:px-6 h-14 flex items-center justify-between gap-3 sm:gap-4 lg:gap-8">
        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
                setDesktopSidebarOpen((v) => !v);
              } else {
                setMobileMenuOpen((v) => !v);
              }
            }}
            aria-label="Toggle navigation sidebar"
            title="Toggle navigation sidebar"
            className="p-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors shrink-0"
          >
            <Menu className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleNavigate('dashboard')}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            CommLab
          </button>
        </div>

        <nav className="hidden lg:flex items-center gap-5 xl:gap-6 text-sm font-medium text-slate-600">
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
            Amplitude Mod Lab
          </button>
          <button
            type="button"
            onClick={() => handleNavigate('fm_lab')}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
              activePage === 'fm_lab' || activePage === 'pm_lab' ? 'text-sky-700 font-semibold' : ''
            }`}
          >
            Angle Mod Lab
          </button>
          <button
            type="button"
            onClick={() => {
              setTheoryTab('experiments');
              handleNavigate('theory');
            }}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
              activePage === 'theory' && theoryTab === 'experiments' ? 'text-sky-700 font-semibold' : ''
            }`}
          >
            Experiments
          </button>
          <button
            type="button"
            onClick={() => {
              setTheoryTab('theory');
              handleNavigate('theory');
            }}
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
              activePage === 'theory' && theoryTab === 'theory' ? 'text-sky-700 font-semibold' : ''
            }`}
          >
            Theories
          </button>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => handleNavigate('system_sim')}
            className="px-2.5 sm:px-3.5 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            End-to-End Link
          </button>
        </div>
      </header>

      <div className="flex-1 flex relative">
        {mobileMenuOpen && (
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 top-14 bg-slate-900/20 z-10 lg:hidden"
            aria-hidden="true"
          />
        )}

        {/* Sidebar */}
        <aside
          className={`${
            mobileMenuOpen
              ? 'block fixed top-14 bottom-0 left-0 max-w-[85vw] z-20 overflow-y-auto shadow-lg lg:shadow-none'
              : 'hidden'
          } ${
            desktopSidebarOpen
              ? 'lg:block lg:static lg:top-auto lg:bottom-auto lg:left-auto lg:max-w-none'
              : 'lg:hidden'
          } w-60 shrink-0 bg-white border-r border-slate-200 p-3 space-y-4`}
        >
          {SIDEBAR_GROUPS.map((group) => (
            <div key={group.groupLabel} className="space-y-1">
              <div className="px-2.5 py-1 text-[11px] font-semibold text-slate-400 tracking-wide">
                {group.groupLabel}
              </div>
              {group.items.map((item) => {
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
            </div>
          ))}

          <div className="pt-3 border-t border-slate-200 space-y-2">
            <div className="px-2.5 text-[11px] font-semibold text-slate-400 tracking-wide">
              Wave Motion
            </div>
            <button
              type="button"
              onClick={toggleGlobal}
              className={`w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                globalPlaying
                  ? 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {globalPlaying ? <Pause className="w-3.5 h-3.5 shrink-0" /> : <Play className="w-3.5 h-3.5 shrink-0" />}
              <span>{globalPlaying ? 'Pause All Waves' : 'Play All Waves'}</span>
            </button>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
              {[0.5, 1, 2].map((mult) => (
                <button
                  key={mult}
                  type="button"
                  onClick={() => setSpeed(mult)}
                  className={`py-1 text-xs font-mono tabular-nums font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    speed === mult
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mult}×
                </button>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <HelpCircle className="w-3.5 h-3.5 text-sky-600 shrink-0" />
              <span>Student Help Guide</span>
            </button>
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 min-w-0 p-3 sm:p-4 lg:p-6">
          {activePage === 'dashboard' && <DashboardPage onNavigate={handleNavigate} />}
          {activePage === 'signal_lab' && <SignalLabPage preset={signalPreset} />}
          {activePage === 'am_lab' && (
            <AmLabPage preset={amPreset} onUseInSystemSim={handleUseInSystemSim} />
          )}
          {activePage === 'fm_lab' && (
            <FmLabPage preset={fmPreset} onUseInSystemSim={handleUseInSystemSim} />
          )}
          {activePage === 'pm_lab' && (
            <PmLabPage preset={pmPreset} onUseInSystemSim={handleUseInSystemSim} />
          )}
          {activePage === 'channel_lab' && <ChannelLabPage />}
          {activePage === 'system_sim' && <SystemSimPage preset={systemPreset} />}
          {activePage === 'compare' && (
            <ComparePage preset={comparePreset} onUseInSystemSim={handleUseInSystemSim} />
          )}
          {activePage === 'media_lab' && <MediaCommPage />}
          {activePage === 'superhet_lab' && <SuperhetPage />}
          {activePage === 'chapter4_rx' && <Chapter4Page />}
          {activePage === 'sampling_coding' && <SamplingCodingPage />}
          {activePage === 'pulse_mod' && <PulseModPage />}
          {activePage === 'digital_mod' && <DigitalModPage />}
          {activePage === 'ofdm_lab' && <OfdmPage />}
          {activePage === 'chapter6_rx' && <Chapter6Page />}
          {activePage === 'theory' && (
            <TheoryPage
              onLaunchExperiment={handleLaunchExperiment}
              onNavigate={handleNavigate}
              activeTab={theoryTab}
              onTabChange={setTheoryTab}
            />
          )}
        </main>
      </div>

      <HelpModal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        onOpenTheory={(nextTab) => {
          setTheoryTab(nextTab);
          handleNavigate('theory');
        }}
      />
    </div>
  );
}
