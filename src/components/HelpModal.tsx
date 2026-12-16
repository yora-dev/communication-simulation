import React from 'react';
import { BookOpen, HelpCircle, X } from 'lucide-react';

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
  onOpenTheory?: (tab: 'experiments' | 'theory') => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ open, onClose, onOpenTheory }) => {
  if (!open) return null;

  const jumpToTheory = (tab: 'experiments' | 'theory') => {
    onOpenTheory?.(tab);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="commlab-help-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-4xl w-full max-h-[90vh] overflow-y-auto shadow-lg">
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-slate-200 sticky top-0 bg-white z-10">
          <div className="flex items-center gap-2 min-w-0">
            <HelpCircle className="w-4 h-4 text-sky-600 shrink-0" />
            <h2 id="commlab-help-title" className="text-sm font-bold text-slate-900 leading-snug">
              CommLab Student Guide &amp; Lab Manual (ECEG-3174)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close help dialog"
            className="p-1 rounded text-slate-500 hover:bg-slate-100 hover:text-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-5 text-xs text-slate-700 leading-relaxed">
          {/* Section 1: End-to-End Architecture */}
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">
              1. Standard 4-Stage Simulator Workflow
            </h3>
            <p>
              Every simulator module executes real DSP computations in TypeScript/Browser Web Audio
              across the complete communication chain. Adjusting any slider or selector recomputes
              all waveforms, spectra, constellations, and metrics live:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                <div className="font-semibold text-slate-900">1. Input Source</div>
                <p className="text-slate-600 mt-1">
                  Choose Sinusoid (sin/cos), Square, Sawtooth, Triangular, Rectangular Pulse,
                  custom Multi-Tone, or upload real Audio/Video clips (≤ 30 s).
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                <div className="font-semibold text-slate-900">2. Tx / Modulator</div>
                <p className="text-slate-600 mt-1">
                  Select modulation scheme and synthesis architecture (e.g., DSB-AM Switching vs.
                  Product, FM Direct VCO vs. Armstrong ×N, SSB Filter vs. Hartley Weaver).
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                <div className="font-semibold text-slate-900">3. Channel Model</div>
                <p className="text-slate-600 mt-1">
                  Apply propagation attenuation (dB) and reproducible seeded AWGN noise (Box-Muller
                  Gaussian) with independent pre- and post-detection SNR readouts.
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                <div className="font-semibold text-slate-900">4. Rx &amp; Metrics</div>
                <p className="text-slate-600 mt-1">
                  Inspect envelope, coherent, discriminator, quadrature, or PLL recovery alongside
                  RMSE, Pearson correlation, bandwidth, and power efficiency.
                </p>
              </div>
            </div>
          </div>

          {/* Section 2: Module Directory by Course Chapter */}
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">
              2. Complete Module Guide by ECEG-3174 Chapter
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="border border-slate-200 rounded-md p-3 space-y-1.5">
                <div className="font-semibold text-sky-800">Ch. 1–2 · Signals, FFT &amp; Spectra</div>
                <ul className="list-disc pl-4 space-y-1 text-slate-600">
                  <li>
                    <strong>Signal Processing Lab:</strong> Build arbitrary multi-tone mixtures,
                    apply time/amplitude operations (shift, scale, reverse, add, multiply), compare
                    Rectangular/Hann/Hamming/Blackman windows and zero-padding, inspect rotating
                    phasors, Hilbert analytic envelopes, and <strong>STFT Spectrograms</strong>.
                  </li>
                  <li>
                    <strong>Channel &amp; Noise:</strong> Isolate attenuation vs. seeded AWGN power
                    and verify empirical noise floor PSD across frequency.
                  </li>
                </ul>
              </div>

              <div className="border border-slate-200 rounded-md p-3 space-y-1.5">
                <div className="font-semibold text-sky-800">Ch. 3 · Analog Modulation &amp; Media</div>
                <ul className="list-disc pl-4 space-y-1 text-slate-600">
                  <li>
                    <strong>AM / FM / PM Labs:</strong> Compare Conventional AM (analytic or
                    Diode+RC), DSB-SC, SSB (USB/LSB), VSB, FM (VCO / Armstrong + Carson &amp;
                    Bessel tables), and PM with carrier phase/frequency offset errors.
                  </li>
                  <li>
                    <strong>End-to-End &amp; Compare:</strong> Switch between{' '}
                    <em>Mode A (Guided)</em> and <em>Mode B (Manual)</em> compatibility checks, or
                    compare multiple modulation/demodulation methods side by side.
                  </li>
                  <li>
                    <strong>Audio &amp; Video Lab:</strong> Transmit real uploaded audio through
                    passband AM/DSB-SC/SSB/FM with original vs. recovered playback, or real video
                    via 8×8 DCT / Pixel-PCM over BPSK/QPSK.
                  </li>
                </ul>
              </div>

              <div className="border border-slate-200 rounded-md p-3 space-y-1.5">
                <div className="font-semibold text-sky-800">Ch. 4 · Receivers &amp; Link Budgets</div>
                <ul className="list-disc pl-4 space-y-1 text-slate-600">
                  <li>
                    <strong>Superheterodyne Rx:</strong> Visualize RF preselector selectivity,
                    high-side vs. low-side local oscillator (LO) mixing, image-frequency
                    interference (<span className="font-mono">f_im = f_c ± 2·f_IF</span>), IF
                    bandpass filtering, and baseband recovery.
                  </li>
                  <li>
                    <strong>Receiver &amp; Link Budget:</strong> Sweep channel SNR to observe FM
                    threshold breakdown, test <strong>FM Pre-Emphasis / De-Emphasis</strong> noise
                    suppression, compute <strong>Cascaded Friis Noise Figure</strong>, thermal
                    sensitivity (<span className="font-mono">kTBF·SNR_min</span>), and Free-Space
                    Path Loss link margins.
                  </li>
                </ul>
              </div>

              <div className="border border-slate-200 rounded-md p-3 space-y-1.5">
                <div className="font-semibold text-sky-800">Ch. 5 · Sampling, Coding &amp; Digital</div>
                <ul className="list-disc pl-4 space-y-1 text-slate-600">
                  <li>
                    <strong>Sampling, PCM &amp; DM:</strong> Trigger Nyquist aliasing, verify{' '}
                    <span className="font-mono">6.02n + 1.76 dB</span> PCM SQNR, compare DPCM and
                    Jayant ADPCM, and induce slope overload / granular noise in Delta Modulation.
                  </li>
                  <li>
                    <strong>Pulse &amp; Digital Mod:</strong> Explore PAM, PWM, PPM, and passband
                    BASK, BFSK, BPSK, QPSK, 8-PSK, and 16-QAM constellations with empirical BER vs.
                    closed-form Q-function theory.
                  </li>
                  <li>
                    <strong>Introductory OFDM:</strong> Inspect orthogonal IFFT/FFT subcarriers,
                    sinc spectral nulls, cyclic prefix (<span className="font-mono">N_CP</span>)
                    overhead, and AWGN constellation scatter.
                  </li>
                </ul>
              </div>
            </div>
          </div>

          {/* Section 3: Practical Troubleshooting & Lab Report Checklist */}
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">
              3. Common Pitfalls &amp; Lab Verification Checklist
            </h3>
            <div className="bg-amber-50/70 border border-amber-200 rounded-md p-3.5 space-y-1.5 text-slate-700">
              <ul className="list-disc pl-4 space-y-1">
                <li>
                  <strong>Nyquist &amp; Carrier Headroom:</strong> Always keep{' '}
                  <span className="font-mono">f_c &gt; B_T / 2</span> and{' '}
                  <span className="font-mono">f_s &gt; 2·(f_c + B_T/2)</span>; otherwise modulated
                  sidebands fold back across DC or Nyquist and distort demodulation.
                </li>
                <li>
                  <strong>AM Overmodulation (μ &gt; 1):</strong> Envelope detectors rectify zero
                  crossings and distort when <span className="font-mono">μ &gt; 1</span>; switch to
                  Coherent Product Detection or keep <span className="font-mono">μ ≤ 1</span>.
                </li>
                <li>
                  <strong>Coherent Carrier Sync:</strong> DSB-SC and SSB cannot be recovered by an
                  envelope detector. Even a small receiver phase error Δφ attenuates output by{' '}
                  <span className="font-mono">cos(Δφ)</span> (zero output at 90° quadrature null!).
                </li>
                <li>
                  <strong>FM Threshold &amp; Pre-Emphasis:</strong> Above ~10–11 dB IF SNR, FM
                  gain follows theory cleanly; below ~10 dB, Rayleigh phase clicks rapidly degrade
                  SNR. Strong pre-emphasis (<span className="font-mono">f_m ≫ f_1</span>) widens
                  Carson bandwidth, so raise channel SNR if threshold clicks appear.
                </li>
                <li>
                  <strong>Harmonic Rich Waveforms:</strong> Square, sawtooth, and triangular waves
                  contain odd/even harmonics (<span className="font-mono">3·f_m, 5·f_m…</span>) that
                  narrowband LPF cutoffs intentionally smooth out—compare against sinusoidal input
                  when checking single-tone textbook formulas.
                </li>
              </ul>
            </div>
          </div>

          {/* Section 4: Plot Interaction & Exports */}
          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900">
              4. Plot Controls, Reset &amp; Report Exports
            </h3>
            <p className="text-slate-600">
              Drag inside any plot to pan, hold <strong>Ctrl + Mouse Wheel</strong> (or use the plot
              toolbar zoom buttons) to inspect fine carrier cycles or FFT sidelobes, click legend
              items to isolate traces, and double-click to reset zoom. Use{' '}
              <strong>Reset</strong> in any module header to restore validated defaults, and export{' '}
              <strong>PNG</strong> figures or <strong>CSV / JSON</strong> datasets directly for your
              ECEG-3174 lab reports.
            </p>
          </div>
        </div>

        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {onOpenTheory && (
              <>
                <button
                  type="button"
                  onClick={() => jumpToTheory('theory')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 rounded-md whitespace-nowrap shrink-0"
                >
                  <BookOpen className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                  Open Theory Reference
                </button>
                <button
                  type="button"
                  onClick={() => jumpToTheory('experiments')}
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 rounded-md whitespace-nowrap shrink-0"
                >
                  Open Guided Experiments
                </button>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white rounded-md whitespace-nowrap shrink-0"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
};
