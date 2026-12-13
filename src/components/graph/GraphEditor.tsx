import React, { useMemo, useRef, useState } from 'react';
import { Layer, InterpolationType } from '../../types/animation';
import { interpolateValue } from '../../engine/animationEngine';
import { Sliders, Activity, X } from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';

interface GraphEditorProps {
  layer: Layer | null;
  currentFrame: number;
  totalFrames: number;
  onClose: () => void;
  onUpdateKeyframe: (prop: string, keyframeId: string, value: number, interpolation: InterpolationType) => void;
}

const INTERP_COLORS: Record<InterpolationType, string> = {
  linear: '#d4d4d8',
  easeIn: '#ec4899',
  easeOut: '#06b6d4',
  easeInOut: '#8b5cf6',
  bounce: '#10b981',
  elastic: '#14b8a6',
  bezier: '#f59e0b',
  hold: '#ef4444',
};

const SAMPLES_PER_SEGMENT = 40;

export const GraphEditor: React.FC<GraphEditorProps> = ({
  layer,
  currentFrame,
  totalFrames,
  onClose,
  onUpdateKeyframe,
}) => {
  const { t } = useI18n();
  const [selectedProperty, setSelectedProperty] = useState<string>('x');
  const [graphType, setGraphType] = useState<'value' | 'speed'>('value');
  const [selectedKfId, setSelectedKfId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const keyframes = layer?.keyframes[selectedProperty] || [];
  const sortedKeyframes = useMemo(
    () => [...keyframes].sort((a, b) => a.frame - b.frame),
    [keyframes]
  );

  const activeKf = useMemo(
    () => sortedKeyframes.find((k) => k.id === selectedKfId) || sortedKeyframes[0] || null,
    [sortedKeyframes, selectedKfId]
  );

  const svgWidth = 800;
  const svgHeight = 200;
  const safeTotalFrames = Math.max(1, totalFrames);
  const frameToX = (frame: number) => (frame / safeTotalFrames) * (svgWidth - 60) + 30;

  const { segments, fullAreaD, graphMin, totalRange, nodePoints } = useMemo(() => {
    if (sortedKeyframes.length < 2) {
      return {
        segments: [] as { id: string; d: string; color: string; interp: InterpolationType }[],
        fullAreaD: '',
        graphMin: 0,
        totalRange: 100,
        nodePoints: [] as { kf: (typeof sortedKeyframes)[number]; cx: number; cy: number; displayVal: number }[],
      };
    }

    type SamplePoint = { frame: number; val: number };
    const sampledBySegment: {
      k1: (typeof sortedKeyframes)[number];
      k2: (typeof sortedKeyframes)[number];
      pts: SamplePoint[];
    }[] = [];

    for (let i = 0; i < sortedKeyframes.length - 1; i++) {
      const k1 = sortedKeyframes[i];
      const k2 = sortedKeyframes[i + 1];
      const frameSpan = Math.max(1, k2.frame - k1.frame);
      const pts: SamplePoint[] = [];

      if (graphType === 'value') {
        if (k1.interpolation === 'hold') {
          pts.push({ frame: k1.frame, val: k1.value });
          pts.push({ frame: k2.frame, val: k1.value });
          pts.push({ frame: k2.frame, val: k2.value });
        } else if (k1.interpolation === 'linear') {
          pts.push({ frame: k1.frame, val: k1.value });
          pts.push({ frame: k2.frame, val: k2.value });
        } else {
          for (let s = 0; s <= SAMPLES_PER_SEGMENT; s++) {
            const p = s / SAMPLES_PER_SEGMENT;
            const frame = k1.frame + frameSpan * p;
            const val = interpolateValue(k1.value, k2.value, p, k1.interpolation, k1, k2);
            pts.push({ frame, val });
          }
        }
      } else {
        // Speed Graph: magnitude of rate-of-change (units per frame)
        if (k1.interpolation === 'hold') {
          pts.push({ frame: k1.frame, val: 0 });
          pts.push({ frame: k2.frame, val: 0 });
        } else {
          const eps = 1 / SAMPLES_PER_SEGMENT;
          for (let s = 0; s <= SAMPLES_PER_SEGMENT; s++) {
            const p = s / SAMPLES_PER_SEGMENT;
            const p0 = Math.max(0, p - eps * 0.5);
            const p1 = Math.min(1, p + eps * 0.5);
            const dp = Math.max(1e-5, p1 - p0);
            const v0 = interpolateValue(k1.value, k2.value, p0, k1.interpolation, k1, k2);
            const v1 = interpolateValue(k1.value, k2.value, p1, k1.interpolation, k1, k2);
            const speed = Math.abs(v1 - v0) / (dp * frameSpan);
            pts.push({ frame: k1.frame + frameSpan * p, val: speed });
          }
        }
      }

      sampledBySegment.push({ k1, k2, pts });
    }

    const allVals = sampledBySegment.flatMap((seg) => seg.pts.map((p) => p.val));
    const rawMin = graphType === 'speed' ? 0 : Math.min(...allVals, ...sortedKeyframes.map((k) => k.value));
    const rawMax = Math.max(...allVals, ...(graphType === 'value' ? sortedKeyframes.map((k) => k.value) : [0.5]));
    const valSpan = Math.max(0.01, rawMax - rawMin);
    const pad = graphType === 'speed' ? valSpan * 0.12 : valSpan * 0.16;
    const gMin = graphType === 'speed' ? 0 : rawMin - pad;
    const gMax = rawMax + pad;
    const range = Math.max(0.01, gMax - gMin);

    const toY = (val: number) => svgHeight - 20 - ((val - gMin) / range) * (svgHeight - 40);

    const builtSegments = sampledBySegment.map(({ k1, pts }) => {
      const d = pts
        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${frameToX(pt.frame).toFixed(2)} ${toY(pt.val).toFixed(2)}`)
        .join(' ');
      return {
        id: `${k1.id}-seg`,
        d,
        color: INTERP_COLORS[k1.interpolation] || '#8b5cf6',
        interp: k1.interpolation,
      };
    });

    const combinedPoints = sampledBySegment.flatMap((seg, idx) => (idx === 0 ? seg.pts : seg.pts.slice(1)));
    const strokeD = combinedPoints
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${frameToX(pt.frame).toFixed(2)} ${toY(pt.val).toFixed(2)}`)
      .join(' ');

    const areaD = combinedPoints.length
      ? `${strokeD} L ${frameToX(combinedPoints[combinedPoints.length - 1].frame).toFixed(2)} ${svgHeight} L ${frameToX(
          combinedPoints[0].frame
        ).toFixed(2)} ${svgHeight} Z`
      : '';

    const nodes = sortedKeyframes.map((kf, idx) => {
      let displayVal = kf.value;
      if (graphType === 'speed') {
        const seg = sampledBySegment[idx] || sampledBySegment[idx - 1];
        displayVal = idx < sampledBySegment.length ? seg?.pts[0]?.val ?? 0 : seg?.pts[seg.pts.length - 1]?.val ?? 0;
      }
      return {
        kf,
        cx: frameToX(kf.frame),
        cy: toY(displayVal),
        displayVal,
      };
    });

    return {
      segments: builtSegments,
      fullAreaD: areaD,
      graphMin: gMin,
      totalRange: range,
      nodePoints: nodes,
    };
  }, [sortedKeyframes, graphType, safeTotalFrames]);

  if (!layer) {
    return (
      <div className="h-64 bg-[#292E36] border-t border-[#353C46] p-6 flex flex-col items-center justify-center text-zinc-500">
        <Sliders className="w-8 h-8 mb-2 opacity-40 text-[#89A2CE]" />
        <p className="text-xs">{t('graphSelectLayer')}</p>
      </div>
    );
  }

  return (
    <div className="h-64 bg-[#292E36] border-t border-[#353C46] flex flex-col select-none relative z-20 shrink-0 text-xs">
      {/* Top Toolbar */}
      <div className="h-9 px-3 bg-[#23272F] border-b border-[#353C46] flex items-center justify-between gap-2 overflow-x-auto">
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1.5 font-semibold text-zinc-200 whitespace-nowrap">
            <Activity className="w-3.5 h-3.5 text-[#89A2CE]" />
            <span>{t('graphTitle', { name: layer.name })}</span>
          </div>

          {/* Property Selector */}
          <div className="flex items-center gap-1 ms-2 text-[11px] text-zinc-400 whitespace-nowrap">
            <span>{t('propertyLabel')}</span>
            <select
              value={selectedProperty}
              onChange={(e) => {
                setSelectedProperty(e.target.value);
                setSelectedKfId(null);
              }}
              className="bg-[#202329] text-zinc-200 border border-[#353C46] rounded px-2 py-0.5 outline-none font-mono"
            >
              <option value="x">{t('propPosX')}</option>
              <option value="y">{t('propPosY')}</option>
              <option value="scaleX">{t('propScale')}</option>
              <option value="rotation">{t('propRotation')}</option>
              <option value="opacity">{t('propOpacity')}</option>
            </select>
          </div>

          {/* Graph Type: Value vs Speed */}
          <div className="flex items-center gap-1 bg-[#202329] p-0.5 rounded border border-[#353C46] text-[10px] whitespace-nowrap">
            <button
              onClick={() => setGraphType('value')}
              className={`px-2 py-0.5 rounded transition-colors ${
                graphType === 'value' ? 'bg-[#4B6B9B] text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {t('valueGraph')}
            </button>
            <button
              onClick={() => setGraphType('speed')}
              className={`px-2 py-0.5 rounded transition-colors ${
                graphType === 'speed' ? 'bg-[#4B6B9B] text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {t('speedGraph')}
            </button>
          </div>

          {/* Active Keyframe Easing Switcher */}
          {activeKf && (
            <div className="flex items-center gap-1.5 ms-1 px-2 py-0.5 rounded bg-[#202329] border border-[#353C46] text-[10px] whitespace-nowrap">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: INTERP_COLORS[activeKf.interpolation] }}
              />
              <span className="text-zinc-400 font-mono tabular-nums">F{activeKf.frame}</span>
              <span className="text-zinc-500">{t('easingLabel')}</span>
              <select
                value={activeKf.interpolation}
                onChange={(e) =>
                  onUpdateKeyframe(
                    selectedProperty,
                    activeKf.id,
                    activeKf.value,
                    e.target.value as InterpolationType
                  )
                }
                className="bg-[#23272F] text-zinc-100 border border-[#353C46] rounded px-1.5 py-0.5 outline-none text-[10px]"
              >
                <option value="linear">{t('interpLinear')}</option>
                <option value="easeIn">{t('interpEaseIn')}</option>
                <option value="easeOut">{t('interpEaseOut')}</option>
                <option value="easeInOut">{t('interpEaseInOut')}</option>
                <option value="bounce">{t('interpBounce')}</option>
                <option value="elastic">{t('interpElastic')}</option>
                <option value="bezier">{t('interpBezier')}</option>
                <option value="hold">{t('interpHold')}</option>
              </select>
            </div>
          )}
        </div>

        {/* Close Button */}
        <button
          onClick={onClose}
          className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#353C46] transition-colors shrink-0"
          title={t('closeGraphEditor')}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* SVG Canvas Curve Display */}
      <div dir="ltr" className="flex-1 bg-[#202329] relative overflow-hidden flex items-center justify-center">
        {sortedKeyframes.length < 2 ? (
          <div dir="auto" className="text-zinc-500 text-center">
            <p>{t('graphMinKeyframes', { prop: selectedProperty })}</p>
          </div>
        ) : (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-full overflow-visible"
            preserveAspectRatio="none"
          >
            <defs>
              <linearGradient id="curveGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={INTERP_COLORS[activeKf?.interpolation || 'easeInOut']} stopOpacity="0.32" />
                <stop offset="100%" stopColor={INTERP_COLORS[activeKf?.interpolation || 'easeInOut']} stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {/* Horizontal Grid lines & value labels */}
            {[0.2, 0.5, 0.8].map((factor) => {
              const y = svgHeight * factor;
              const gridVal = graphMin + (1 - (y - 20) / (svgHeight - 40)) * totalRange;
              return (
                <g key={`grid-y-${factor}`}>
                  <line
                    x1="0"
                    y1={y}
                    x2={svgWidth}
                    y2={y}
                    stroke="#282d38"
                    strokeWidth="1"
                    strokeDasharray="2 3"
                  />
                  <text x="6" y={y - 3} fill="#71717a" fontSize="9" fontFamily="monospace">
                    {Number.isFinite(gridVal) ? gridVal.toFixed(1) : ''}
                  </text>
                </g>
              );
            })}

            {/* Current Frame Line */}
            <line
              x1={frameToX(currentFrame)}
              y1="0"
              x2={frameToX(currentFrame)}
              y2={svgHeight}
              stroke="#f43f5e"
              strokeWidth="1.5"
            />

            {/* Filled Area below curve */}
            {fullAreaD && <path d={fullAreaD} fill="url(#curveGradient)" />}

            {/* Segment Curve Strokes color-coded per easing */}
            {segments.map((seg) => (
              <path
                key={seg.id}
                d={seg.d}
                fill="none"
                stroke={seg.color}
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}

            {/* Keyframe Nodes & Tangent Handles */}
            {nodePoints.map(({ kf, cx, cy, displayVal }) => {
              const nodeColor = INTERP_COLORS[kf.interpolation] || '#8b5cf6';
              const isNodeActive = activeKf?.id === kf.id;
              return (
                <g
                  key={kf.id}
                  onClick={() => setSelectedKfId(kf.id)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isNodeActive ? 8 : 6}
                    fill={nodeColor}
                    fillOpacity={isNodeActive ? 0.45 : 0.25}
                  />
                  <circle
                    cx={cx}
                    cy={cy}
                    r="4"
                    fill="#ffffff"
                    stroke={nodeColor}
                    strokeWidth="2"
                  >
                    <title>
                      {`Frame ${kf.frame}: ${Number(displayVal.toFixed(2))} (${kf.interpolation})`}
                    </title>
                  </circle>
                  {kf.interpolation === 'bezier' && graphType === 'value' && (
                    <>
                      <line
                        x1={cx - 24}
                        y1={cy}
                        x2={cx + 24}
                        y2={cy}
                        stroke="#f59e0b"
                        strokeWidth="1.5"
                      />
                      <circle cx={cx - 24} cy={cy} r="3" fill="#f59e0b" />
                      <circle cx={cx + 24} cy={cy} r="3" fill="#f59e0b" />
                    </>
                  )}
                </g>
              );
            })}
          </svg>
        )}
      </div>
    </div>
  );
};
