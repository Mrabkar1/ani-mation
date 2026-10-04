import React, { useState, useRef } from 'react';
import { Layer, Keyframe, InterpolationType } from '../../types/animation';
import { Sliders, Activity, CornerUpRight, RotateCcw, X } from 'lucide-react';

interface GraphEditorProps {
  layer: Layer | null;
  currentFrame: number;
  totalFrames: number;
  onClose: () => void;
  onUpdateKeyframe: (prop: string, keyframeId: string, value: number, interpolation: InterpolationType) => void;
}

export const GraphEditor: React.FC<GraphEditorProps> = ({
  layer,
  currentFrame,
  totalFrames,
  onClose,
  onUpdateKeyframe,
}) => {
  const [selectedProperty, setSelectedProperty] = useState<string>('x');
  const [graphType, setGraphType] = useState<'value' | 'speed'>('value');
  const svgRef = useRef<SVGSVGElement>(null);

  if (!layer) {
    return (
      <div className="h-64 bg-[#111219] border-t border-[#222533] p-6 flex flex-col items-center justify-center text-zinc-500">
        <Sliders className="w-8 h-8 mb-2 opacity-40 text-violet-400" />
        <p className="text-xs">Select a layer to view and edit animation curves in the Graph Editor.</p>
      </div>
    );
  }

  const keyframes = layer.keyframes[selectedProperty] || [];
  const sortedKeyframes = [...keyframes].sort((a, b) => a.frame - b.frame);

  // Determine graph bounds
  const values = sortedKeyframes.map((k) => k.value);
  const minVal = values.length ? Math.min(...values) : 0;
  const maxVal = values.length ? Math.max(...values) : 100;
  const valRange = Math.max(1, maxVal - minVal);
  const padding = valRange * 0.15;

  const graphMin = minVal - padding;
  const graphMax = maxVal + padding;
  const totalRange = graphMax - graphMin;

  const svgWidth = 800;
  const svgHeight = 200;

  const frameToX = (frame: number) => (frame / totalFrames) * (svgWidth - 60) + 30;
  const valueToY = (val: number) =>
    svgHeight - 20 - ((val - graphMin) / totalRange) * (svgHeight - 40);

  // Generate SVG path for the curve
  let pathD = '';
  if (sortedKeyframes.length > 0) {
    pathD = `M ${frameToX(sortedKeyframes[0].frame)} ${valueToY(sortedKeyframes[0].value)}`;
    for (let i = 0; i < sortedKeyframes.length - 1; i++) {
      const k1 = sortedKeyframes[i];
      const k2 = sortedKeyframes[i + 1];

      const x1 = frameToX(k1.frame);
      const y1 = valueToY(k1.value);
      const x2 = frameToX(k2.frame);
      const y2 = valueToY(k2.value);

      if (k1.interpolation === 'linear' || k1.interpolation === 'hold') {
        pathD += ` L ${x2} ${y2}`;
      } else {
        // Cubic bezier spline representation
        const dx = x2 - x1;
        const cp1x = x1 + dx * 0.45;
        const cp1y = y1;
        const cp2x = x2 - dx * 0.45;
        const cp2y = y2;
        pathD += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${x2} ${y2}`;
      }
    }
  }

  return (
    <div className="h-64 bg-[#111219] border-t border-[#222533] flex flex-col select-none relative z-20 shrink-0 text-xs">
      {/* Top Toolbar */}
      <div className="h-8 px-3 bg-[#151722] border-b border-[#232635] flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
            <Activity className="w-3.5 h-3.5 text-violet-400" />
            <span>Graph Editor: {layer.name}</span>
          </div>

          {/* Property Selector */}
          <div className="flex items-center gap-1 ml-3 text-[11px] text-zinc-400">
            <span>Property:</span>
            <select
              value={selectedProperty}
              onChange={(e) => setSelectedProperty(e.target.value)}
              className="bg-[#1e202e] text-zinc-200 border border-[#2b2e40] rounded px-2 py-0.5 outline-none font-mono"
            >
              <option value="x">Position X</option>
              <option value="y">Position Y</option>
              <option value="scaleX">Scale</option>
              <option value="rotation">Rotation</option>
              <option value="opacity">Opacity</option>
            </select>
          </div>

          {/* Graph Type: Value vs Speed */}
          <div className="flex items-center gap-1 bg-[#1a1c26] p-0.5 rounded border border-[#272a3b] text-[10px]">
            <button
              onClick={() => setGraphType('value')}
              className={`px-2 py-0.5 rounded ${
                graphType === 'value' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Value Graph
            </button>
            <button
              onClick={() => setGraphType('speed')}
              className={`px-2 py-0.5 rounded ${
                graphType === 'speed' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Speed Graph
            </button>
          </div>
        </div>

        {/* Close Button */}
        <button
          onClick={onClose}
          className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#202230]"
          title="Close Graph Editor"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* SVG Canvas Curve Display */}
      <div className="flex-1 bg-[#0b0c12] relative overflow-hidden flex items-center justify-center">
        {sortedKeyframes.length < 2 ? (
          <div className="text-zinc-500 text-center">
            <p>Add at least 2 keyframes to property "{selectedProperty}" to view curves.</p>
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
                <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.4" />
                <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {/* Horizontal Grid lines */}
            {[0.25, 0.5, 0.75].map((factor) => {
              const y = svgHeight * factor;
              return (
                <line
                  key={`grid-y-${factor}`}
                  x1="0"
                  y1={y}
                  x2={svgWidth}
                  y2={y}
                  stroke="#1c1e2b"
                  strokeWidth="1"
                  strokeDasharray="2 2"
                />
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
            <path
              d={`${pathD} L ${frameToX(sortedKeyframes[sortedKeyframes.length - 1].frame)} ${svgHeight} L ${frameToX(
                sortedKeyframes[0].frame
              )} ${svgHeight} Z`}
              fill="url(#curveGradient)"
            />

            {/* Curve Stroke */}
            <path d={pathD} fill="none" stroke="#8b5cf6" strokeWidth="2.5" />

            {/* Keyframe Nodes & Tangent Handles */}
            {sortedKeyframes.map((kf) => {
              const cx = frameToX(kf.frame);
              const cy = valueToY(kf.value);
              return (
                <g key={kf.id} className="cursor-pointer">
                  {/* Outer glow */}
                  <circle cx={cx} cy={cy} r="6" fill="#8b5cf6" fillOpacity="0.3" />
                  {/* Center Node */}
                  <circle
                    cx={cx}
                    cy={cy}
                    r="4"
                    fill="#ffffff"
                    stroke="#8b5cf6"
                    strokeWidth="2"
                  >
                    <title>{`Frame ${kf.frame}: ${kf.value} (${kf.interpolation})`}</title>
                  </circle>
                  {/* Tangent Handle Indicators for Bezier */}
                  {kf.interpolation === 'bezier' && (
                    <>
                      <line
                        x1={cx - 24}
                        y1={cy}
                        x2={cx + 24}
                        y2={cy}
                        stroke="#06b6d4"
                        strokeWidth="1.5"
                      />
                      <circle cx={cx - 24} cy={cy} r="3" fill="#06b6d4" />
                      <circle cx={cx + 24} cy={cy} r="3" fill="#06b6d4" />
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
