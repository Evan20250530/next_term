import React from 'react';

interface SparklineProps {
  values: number[];
  max?: number;
  width?: number;
  height?: number;
  color: string;
  fillOpacity?: number;
}

export const Sparkline: React.FC<SparklineProps> = ({
  values,
  max,
  width = 58,
  height = 20,
  color,
  fillOpacity = 0.2,
}) => {
  if (values.length === 0) {
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <line
          x1={0}
          y1={height - 1}
          x2={width}
          y2={height - 1}
          stroke="rgba(148,163,184,0.22)"
          strokeWidth={1}
        />
      </svg>
    );
  }

  const peak = max ?? Math.max(1, ...values);
  const padY = 2;
  const usableH = Math.max(2, height - padY * 2);
  const stepX = values.length > 1 ? width / (values.length - 1) : width;

  const points = values.map((v, idx) => {
    const ratio = Math.max(0, Math.min(1, v / peak));
    const x = values.length > 1 ? idx * stepX : width;
    const y = height - padY - ratio * usableH;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePath = values.length === 1 ? `M 0,${points[0].split(',')[1]} L ${points[0]}` : `M ${points.join(' L ')}`;
  const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      shapeRendering="geometricPrecision"
      style={{ display: 'block' }}
    >
      <path d={areaPath} fill={color} fillOpacity={fillOpacity} />
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
};
