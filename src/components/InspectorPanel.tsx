import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ClipboardCopy,
  Copy,
  Download,
  Pipette,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  CropBounds,
  DespillOption,
  ProcessingSettings,
  ProcessStats,
  ToolMode,
} from '../types';
import { NAMED_COLORS, parseColorSpec } from '../lib/bgRemoverEngine';
import { HelpTip } from './HelpTip';

interface InspectorPanelProps {
  hasItem: boolean;
  settings: ProcessingSettings;
  stats: ProcessStats | null;
  cropPreviewBounds: CropBounds | null;
  suffix: string;
  autoCrop: boolean;
  cropPadding: number;
  tool: ToolMode;
  brushSize: number;
  hasMask: boolean;
  queueCount: number;
  onChangeSettings: (patch: Partial<ProcessingSettings>) => void;
  onResetSettings: () => void;
  onChangeSuffix: (suffix: string) => void;
  onChangeAutoCrop: (enabled: boolean) => void;
  onChangeCropPadding: (padding: number) => void;
  onActivateEyedropper: () => void;
  onChangeBrushSize: (size: number) => void;
  onClearMask: () => void;
  onApplyToAll: () => void;
  onCopyCurrent: () => void;
  onDownloadCurrent: () => void;
  onDownloadAllZip: () => void;
  isExportingZip: boolean;
}

const DESPILL_OPTIONS: { value: DespillOption; label: string }[] = [
  { value: 'auto', label: '自動' },
  { value: 'none', label: 'なし' },
  { value: 'green', label: '緑' },
  { value: 'magenta', label: 'マゼンタ' },
  { value: 'blue', label: '青' },
  { value: 'cyan', label: 'シアン' },
  { value: 'red', label: '赤' },
];

const DESPILL_LABEL_MAP: Record<string, string> = {
  none: 'なし',
  green: '緑',
  magenta: 'マゼンタ',
  blue: '青',
  cyan: 'シアン',
  red: '赤',
};

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  hasItem,
  settings,
  stats,
  cropPreviewBounds,
  suffix,
  autoCrop,
  cropPadding,
  tool,
  brushSize,
  hasMask,
  queueCount,
  onChangeSettings,
  onResetSettings,
  onChangeSuffix,
  onChangeAutoCrop,
  onChangeCropPadding,
  onActivateEyedropper,
  onChangeBrushSize,
  onClearMask,
  onApplyToAll,
  onCopyCurrent,
  onDownloadCurrent,
  onDownloadAllZip,
  isExportingZip,
}) => {
  const isAutoBg = settings.bgSpec.trim().toLowerCase() === 'auto';
  const effectiveHex = isAutoBg
    ? (stats?.bgHex ?? '#00FF00')
    : (() => {
        const parsed = parseColorSpec(settings.bgSpec);
        if (!parsed) return '#00FF00';
        const toHex = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
        return `#${toHex(parsed[0])}${toHex(parsed[1])}${toHex(parsed[2])}`;
      })();

  const [hexDraft, setHexDraft] = useState(effectiveHex);
  useEffect(() => {
    setHexDraft(effectiveHex);
  }, [effectiveHex]);

  const isPureGreenMethod = stats ? stats.method === 'green_excess' : true;
  const effectiveLow =
    settings.low !== null ? settings.low : (stats?.autoLow ?? (isPureGreenMethod ? 18 : 65));
  const effectiveHigh =
    settings.high !== null ? settings.high : (stats?.autoHigh ?? (isPureGreenMethod ? 95 : 165));

  const lowMax = isPureGreenMethod ? 120 : 250;
  const highMax = isPureGreenMethod ? 200 : 420;

  const [showAdvanced, setShowAdvanced] = useState(false);

  const presets: {
    id: string;
    label: string;
    description: string;
    patch: Partial<ProcessingSettings>;
  }[] = [
    {
      id: 'auto',
      label: 'おまかせ（標準）',
      description: 'まずはこれ。バランスのよい自動設定',
      patch: {
        low: null,
        high: null,
        gamma: 1.25,
        unmix: true,
        despill: 'auto',
        despillStrength: 1.0,
        contiguousOnly: false,
        edgeShrink: 0,
      },
    },
    {
      id: 'clean_edge',
      label: 'フチ・もやを強く消す',
      description: '輪郭に残った薄い色やもやを強めに除去（1px収縮あり）',
      patch: {
        low: isPureGreenMethod ? 28 : 88,
        high: isPureGreenMethod ? 118 : 185,
        gamma: 1.85,
        unmix: true,
        despill: 'auto',
        despillStrength: 1.0,
        contiguousOnly: false,
        edgeShrink: 1,
      },
    },
    {
      id: 'soft_hair',
      label: '髪・羽根を残す',
      description: '細い毛先や半透明の羽根を柔らかく保持',
      patch: {
        low: isPureGreenMethod ? 10 : 42,
        high: isPureGreenMethod ? 80 : 140,
        gamma: 0.9,
        unmix: true,
        despill: 'auto',
        despillStrength: 0.85,
        contiguousOnly: false,
        edgeShrink: 0,
      },
    },
    {
      id: 'protect_inner',
      label: '瞳・服の抜けを防ぐ',
      description: '外周と繋がった背景のみを透過して内側を保護',
      patch: {
        low: null,
        high: null,
        gamma: 1.25,
        unmix: true,
        despill: 'auto',
        despillStrength: 0.65,
        contiguousOnly: true,
        edgeShrink: 0,
      },
    },
  ];

  const isPresetActive = (p: (typeof presets)[number]) =>
    settings.low === p.patch.low &&
    settings.high === p.patch.high &&
    settings.gamma === p.patch.gamma &&
    settings.unmix === p.patch.unmix &&
    settings.despill === p.patch.despill &&
    settings.despillStrength === p.patch.despillStrength &&
    settings.contiguousOnly === p.patch.contiguousOnly &&
    settings.edgeShrink === p.patch.edgeShrink;

  return (
    <aside className="w-full lg:w-[300px] max-h-[44%] lg:max-h-none shrink-0 border-t lg:border-t-0 lg:border-l border-[#242934] bg-[#14171e] flex flex-col lg:h-full overflow-hidden">
      <div className="flex-1 overflow-y-auto divide-y divide-[#202530]">
        {/* Section 0: Beginner-friendly Quick Presets */}
        <section className="p-4 space-y-2.5">
          <div className="flex items-center gap-1.5">
            <h2 className="text-xs font-semibold text-[#e2e8f0]">お悩み別プリセット</h2>
            <HelpTip
              title="お悩み別プリセット"
              text="細かい数値を知らなくても、結果を見ながらボタンを押すだけで調整できます。あとから「詳細調整」で微調整することもできます。"
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {presets.map((p) => {
              const active = isPresetActive(p);
              return (
                <button
                  key={p.id}
                  type="button"
                  title={p.description}
                  disabled={!hasItem}
                  onClick={() => onChangeSettings(p.patch)}
                  className={`px-2.5 py-2 text-left rounded border transition-colors disabled:opacity-40 disabled:pointer-events-none cursor-pointer ${
                    active
                      ? 'bg-[#2563eb]/20 border-[#3b82f6] text-[#f1f5f9]'
                      : 'bg-[#0f1115] border-[#252b38] text-[#cbd5e1] hover:border-[#3d475c] hover:text-white'
                  }`}
                >
                  <div className="text-[11px] font-medium leading-tight whitespace-nowrap truncate">
                    {p.label}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Section 1: Background Color */}
        <section className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <h2 className="text-xs font-semibold text-[#e2e8f0]">背景色</h2>
              <HelpTip
                title="背景色の指定"
                text="透過したい単色背景の色です。「外周から自動判定」は画像の四辺の色（中央値）から自動で取得します。グラデーションや端にキャラが寄っている場合は、スポイトや色マスで手動指定してください。"
              />
            </div>
            <button
              type="button"
              onClick={() => onChangeSettings({ bgSpec: 'auto', low: null, high: null })}
              className={`text-xs transition-colors cursor-pointer ${
                isAutoBg
                  ? 'text-[#60a5fa] font-medium'
                  : 'text-[#94a3b8] hover:text-[#e2e8f0]'
              }`}
            >
              外周から自動判定
            </button>
          </div>

          <div className="flex items-center gap-2">
            <label className="relative w-9 h-9 rounded border border-[#333b4a] overflow-hidden shrink-0 cursor-pointer">
              <input
                type="color"
                value={effectiveHex}
                onChange={(e) =>
                  onChangeSettings({ bgSpec: e.target.value.toUpperCase() })
                }
                aria-label="背景色を選択"
                className="absolute inset-0 w-[160%] h-[160%] -top-[30%] -left-[30%] cursor-pointer"
              />
            </label>
            <input
              type="text"
              value={hexDraft}
              onChange={(e) => setHexDraft(e.target.value)}
              onBlur={() => {
                if (parseColorSpec(hexDraft)) {
                  onChangeSettings({ bgSpec: hexDraft.trim() });
                } else {
                  setHexDraft(effectiveHex);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && parseColorSpec(hexDraft)) {
                  onChangeSettings({ bgSpec: hexDraft.trim() });
                }
              }}
              placeholder="#00FF00"
              aria-label="背景色 HEXコード"
              className="flex-1 min-w-0 h-9 px-2.5 text-xs font-mono tabular-nums bg-[#0f1115] border border-[#2a3140] rounded text-[#f1f5f9] focus:outline-none focus:border-[#3b82f6]"
            />
            <button
              type="button"
              onClick={onActivateEyedropper}
              title="画像からスポイトで取得 (I)"
              className={`h-9 w-9 flex items-center justify-center rounded border transition-colors shrink-0 cursor-pointer ${
                tool === 'eyedropper'
                  ? 'bg-[#2563eb] border-[#2563eb] text-white'
                  : 'bg-[#0f1115] border-[#2a3140] text-[#94a3b8] hover:text-[#f1f5f9] hover:border-[#475569]'
              }`}
            >
              <Pipette className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-11 gap-1 pt-0.5">
            {NAMED_COLORS.map((preset) => {
              const selected =
                settings.bgSpec.toLowerCase() === preset.key ||
                (!isAutoBg && effectiveHex === preset.hex);
              return (
                <button
                  key={preset.key}
                  type="button"
                  title={`${preset.label} (${preset.hex})`}
                  onClick={() => onChangeSettings({ bgSpec: preset.key })}
                  className={`aspect-square rounded-sm border transition-transform cursor-pointer ${
                    selected
                      ? 'border-[#3b82f6] ring-1 ring-[#3b82f6] scale-110 z-10'
                      : 'border-[#333b4a] hover:scale-105'
                  }`}
                  style={{ backgroundColor: preset.hex }}
                />
              );
            })}
          </div>
        </section>

        {/* Collapsible Advanced Settings (Soft Matte + Despill) */}
        <section className="bg-[#14171e]">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            aria-expanded={showAdvanced}
            className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left hover:bg-[#191d26] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-[#e2e8f0]">詳細調整</span>
              <span className="text-[11px] text-[#64748b]">
                しきい値・デスピル
              </span>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-[#94a3b8] transition-transform duration-150 ${
                showAdvanced ? 'rotate-180' : 'rotate-0'
              }`}
            />
          </button>

          {showAdvanced && (
            <div className="divide-y divide-[#202530] border-t border-[#202530]">
              {/* Soft Matte */}
              <div className="p-4 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-xs font-semibold text-[#e2e8f0]">ソフトマット</h3>
                    <HelpTip
                      title="ソフトマットの仕組み"
                      text="背景色が純緑のときは「緑超過量モード（髪の隙間や羽根に強い）」、それ以外の色では「加重RGB距離モード」に自動で切り替わります。"
                    />
                  </div>
                  <span className="text-xs text-[#64748b] whitespace-nowrap">
                    {isPureGreenMethod ? '緑超過量モード' : '加重RGB距離モード'}
                  </span>
                </div>

                <SliderRow
                  label="下限しきい値 (Low)"
                  helpText="この値より背景色に近いピクセルを完全に透明にします。右へ上げると背景の残りや薄いモヤが消えますが、上げすぎると被写体の薄い色まで削れます。"
                  value={effectiveLow}
                  min={0}
                  max={lowMax}
                  step={1}
                  isAuto={settings.low === null}
                  onResetAuto={() => onChangeSettings({ low: null })}
                  onChange={(val) => {
                    if (val >= effectiveHigh) {
                      onChangeSettings({ low: val, high: val + 1 });
                    } else {
                      onChangeSettings({ low: val });
                    }
                  }}
                />

                <SliderRow
                  label="上限しきい値 (High)"
                  helpText="この値より背景色から遠いピクセルを完全に不透明（残す）にします。左へ下げると輪郭がくっきり残り、右へ上げると半透明の隙間やフチが広く抜けます。"
                  value={effectiveHigh}
                  min={1}
                  max={highMax}
                  step={1}
                  isAuto={settings.high === null}
                  onResetAuto={() => onChangeSettings({ high: null })}
                  onChange={(val) => {
                    if (val <= effectiveLow) {
                      onChangeSettings({ low: Math.max(0, val - 1), high: val });
                    } else {
                      onChangeSettings({ high: val });
                    }
                  }}
                />

                <SliderRow
                  label="エッジ引き締め (Gamma)"
                  helpText="半透明になったフチの濃さを調整します。値を上げるほど薄い背景もやが削れて輪郭が引き締まり、下げるほど柔らかい半透明の羽根や髪の毛先が残ります。"
                  value={settings.gamma}
                  min={0.5}
                  max={3.0}
                  step={0.05}
                  decimals={2}
                  onChange={(val) => onChangeSettings({ gamma: val })}
                />

                <SliderRow
                  label="輪郭の削り (収縮)"
                  helpText="透過した境界だけを内側に1〜4px削ります。しきい値を上げずに、頑固な緑や白の1pxフチを綺麗に落としたいときに有効です。"
                  value={settings.edgeShrink}
                  min={0}
                  max={4}
                  step={1}
                  unit="px"
                  onChange={(val) => onChangeSettings({ edgeShrink: val })}
                />

                <div className="space-y-2.5 pt-1">
                  <ToggleRow
                    label="混色分離 (Unmix)"
                    description="半透明エッジから背景色を分離"
                    helpText="髪の先やアンチエイリアスのフチに混ざった背景色を引き算し、キャラ本来の色を取り戻します。オフにするとフチに背景色のにじみが残りやすくなります。"
                    checked={settings.unmix}
                    onChange={(checked) => onChangeSettings({ unmix: checked })}
                  />
                  <ToggleRow
                    label="外周と繋がる背景のみ透過"
                    description="瞳や服など内側の同系色を保護"
                    helpText="オンにすると画像の外側から繋がっている背景だけを消します。緑の瞳や服が一緒に抜けてしまう場合に有効です（ただし髪で囲まれた閉じた隙間は残ります）。"
                    checked={settings.contiguousOnly}
                    onChange={(checked) => onChangeSettings({ contiguousOnly: checked })}
                  />
                </div>
              </div>

              {/* Despill */}
              <div className="p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-xs font-semibold text-[#e2e8f0]">デスピル（色移り除去）</h3>
                    <HelpTip
                      title="デスピルとは"
                      text="背景色が輪郭や髪に反射して残った色かぶり（緑のフチなど）を抑えます。「自動」は背景色から最適な色を選びます。キャラ本来の色が変わるときは「なし」や強度調整を使ってください。"
                    />
                  </div>
                  {settings.despill === 'auto' && stats && (
                    <span className="text-xs text-[#64748b] whitespace-nowrap">
                      判定: {DESPILL_LABEL_MAP[stats.effectiveDespill] ?? stats.effectiveDespill}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-4 gap-1">
                  {DESPILL_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onChangeSettings({ despill: opt.value })}
                      className={`py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap cursor-pointer ${
                        settings.despill === opt.value
                          ? 'bg-[#2563eb]/20 border-[#3b82f6] text-[#93c5fd]'
                          : 'bg-[#0f1115] border-[#252b38] text-[#94a3b8] hover:text-[#e2e8f0]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <SliderRow
                  label="デスピル強度"
                  helpText="色移り除去の効き具合です。100%で標準の強さになります。緑の服や瞳がくすんで見える場合は下げてください。"
                  value={Math.round(settings.despillStrength * 100)}
                  min={0}
                  max={100}
                  step={1}
                  unit="%"
                  onChange={(val) => onChangeSettings({ despillStrength: val / 100 })}
                />
              </div>
            </div>
          )}
        </section>

        {/* Section 4: Mask Brush */}
        <section className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <h2 className="text-xs font-semibold text-[#e2e8f0]">手動マスクブラシ</h2>
              <HelpTip
                title="手動マスクの使い方"
                text="自動透過で消えすぎた箇所を「残す (B)」で元の色に戻し、残ってしまった背景を「消す (E)」で透明にできます。Ctrl+Z / Ctrl+Shift+Z で取り消し・やり直しできます。"
              />
            </div>
            {hasMask && (
              <button
                type="button"
                onClick={onClearMask}
                className="flex items-center gap-1 text-xs text-[#f87171] hover:text-[#fca5a5] cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                クリア
              </button>
            )}
          </div>
          <SliderRow
            label="ブラシサイズ"
            helpText="残す・消すブラシの直径（元画像ピクセル基準）です。キーボードの [ / ] でも素早く変更できます。"
            value={brushSize}
            min={4}
            max={180}
            step={2}
            unit="px"
            onChange={onChangeBrushSize}
          />
          <p className="text-xs text-[#64748b] leading-relaxed">
            「残す (B)」で抜けすぎた瞳や衣装を復元、「消す (E)」で残った背景を透過できます。
          </p>
        </section>

        {/* Section 5: Current stats (clean unboxed metadata) */}
        {stats && (
          <section className="p-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#64748b]">元サイズ</span>
              <span className="font-mono tabular-nums text-[#cbd5e1]">
                {stats.width} × {stats.height}
              </span>
            </div>
            {autoCrop && cropPreviewBounds && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#64748b]">保存サイズ</span>
                <span className="font-mono tabular-nums text-[#93c5fd]">
                  {cropPreviewBounds.width} × {cropPreviewBounds.height}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#64748b]">透過面積</span>
              <span className="font-mono tabular-nums text-[#cbd5e1]">
                {stats.transparentPct.toFixed(1)}%
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#64748b]">適用背景色</span>
              <span className="flex items-center gap-1.5 font-mono tabular-nums text-[#cbd5e1]">
                <span
                  className="w-2.5 h-2.5 rounded-xs border border-white/20"
                  style={{ backgroundColor: stats.bgHex }}
                />
                {stats.bgHex}
              </span>
            </div>
          </section>
        )}

        {/* Section 6: Export options */}
        <section className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <h2 className="text-xs font-semibold text-[#e2e8f0]">書き出し設定</h2>
              <HelpTip
                title="書き出し設定"
                text="余白の自動トリミングや保存するPNGファイル名の末尾を指定できます。複数枚あるときは「全枚に適用」で同じ設定をまとめて反映できます。"
              />
            </div>
            <button
              type="button"
              disabled={!hasItem}
              onClick={onResetSettings}
              className="flex items-center gap-1 text-xs text-[#94a3b8] hover:text-[#f1f5f9] disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              初期値に戻す
            </button>
          </div>

          <ToggleRow
            label="余白を自動トリミング"
            description="保存・コピー時に周りの透明部分を削除"
            helpText="キャラや素材の周りの不要な透明余白を自動で切り詰めます。アイコンやサムネ素材にそのまま使いたいときに便利です。"
            checked={autoCrop}
            onChange={onChangeAutoCrop}
          />
          {autoCrop && (
            <SliderRow
              label="残す余白"
              helpText="切り抜いたあとに上下左右へ少しだけ残す透明余白の幅です。"
              value={cropPadding}
              min={0}
              max={64}
              step={2}
              unit="px"
              onChange={onChangeCropPadding}
            />
          )}

          <label className="block space-y-1">
            <span className="text-xs text-[#94a3b8]">出力ファイル名の末尾</span>
            <input
              type="text"
              value={suffix}
              onChange={(e) => onChangeSuffix(e.target.value)}
              placeholder="_transparent"
              className="w-full h-8 px-2.5 text-xs font-mono bg-[#0f1115] border border-[#2a3140] rounded text-[#f1f5f9] focus:outline-none focus:border-[#3b82f6]"
            />
          </label>
          {queueCount > 1 && (
            <button
              type="button"
              onClick={onApplyToAll}
              className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-medium text-[#cbd5e1] bg-[#1c212c] hover:bg-[#252c3b] border border-[#2e3646] rounded transition-colors cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              現在の設定を全 {queueCount} 枚に適用
            </button>
          )}
        </section>
      </div>

      {/* Bottom Sticky Export Footer */}
      <div className="p-4 border-t border-[#242934] bg-[#11141b] space-y-2 shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!hasItem}
            onClick={onDownloadCurrent}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-medium text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-35 disabled:pointer-events-none rounded-md transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            PNG保存
          </button>
          <button
            type="button"
            disabled={!hasItem}
            onClick={onCopyCurrent}
            title="透過PNGをクリップボードにコピー"
            className="px-3 py-2.5 flex items-center justify-center gap-1.5 text-xs font-medium text-[#e2e8f0] bg-[#1b202b] hover:bg-[#252c3b] border border-[#2e3646] disabled:opacity-35 disabled:pointer-events-none rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ClipboardCopy className="w-4 h-4" />
            コピー
          </button>
        </div>
        {queueCount > 1 && (
          <button
            type="button"
            disabled={isExportingZip}
            onClick={onDownloadAllZip}
            className="w-full flex items-center justify-center gap-2 py-2 text-xs font-medium text-[#cbd5e1] bg-[#1b202b] hover:bg-[#252c3b] border border-[#2c3444] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
          >
            {isExportingZip ? 'ZIP作成中...' : `全 ${queueCount} 枚をZIPで一括保存`}
          </button>
        )}
      </div>
    </aside>
  );
};

interface SliderRowProps {
  label: string;
  helpText?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  decimals?: number;
  unit?: string;
  isAuto?: boolean;
  onResetAuto?: () => void;
  onChange: (value: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  helpText,
  value,
  min,
  max,
  step,
  decimals = 0,
  unit = '',
  isAuto,
  onResetAuto,
  onChange,
}) => (
  <div className="space-y-1.5">
    <div className="flex items-center justify-between gap-2 text-xs">
      <div className="flex items-center gap-1 min-w-0">
        <span className="text-[#cbd5e1] truncate">{label}</span>
        {helpText && <HelpTip title={label} text={helpText} />}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {isAuto === false && onResetAuto && (
          <button
            type="button"
            onClick={onResetAuto}
            className="text-[11px] text-[#60a5fa] hover:underline cursor-pointer"
          >
            自動
          </button>
        )}
        <span className="font-mono tabular-nums text-[#f1f5f9]">
          {decimals > 0 ? value.toFixed(decimals) : Math.round(value)}
          {unit}
          {isAuto ? ' (自動)' : ''}
        </span>
      </div>
    </div>
    <input
      type="range"
      className="studio-slider"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
    />
  </div>
);

interface ToggleRowProps {
  label: string;
  description: string;
  helpText?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

const ToggleRow: React.FC<ToggleRowProps> = ({
  label,
  description,
  helpText,
  checked,
  onChange,
}) => (
  <div className="flex items-center justify-between gap-3">
    <div className="min-w-0">
      <div className="flex items-center gap-1">
        <span className="text-xs font-medium text-[#cbd5e1]">{label}</span>
        {helpText && <HelpTip title={label} text={helpText} />}
      </div>
      <div className="text-[11px] text-[#64748b] leading-tight mt-0.5">{description}</div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative w-9 h-5 rounded-full transition-colors shrink-0 cursor-pointer ${
        checked ? 'bg-[#2563eb]' : 'bg-[#282f3d]'
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
          checked ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </button>
  </div>
);
