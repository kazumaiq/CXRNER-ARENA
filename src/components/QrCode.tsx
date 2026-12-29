import { useMemo } from "react";
import { encodeQrMatrix } from "../../shared/qr";

export function QrCode({
  value,
  size = 164,
  fg = "#08060E",
  bg = "#F8F7FC",
}: {
  value: string;
  size?: number;
  fg?: string;
  bg?: string;
}) {
  const matrix = useMemo(() => encodeQrMatrix(value), [value]);
  const quiet = 3;
  const dim = matrix.length + quiet * 2;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${dim} ${dim}`}
      role="img"
      aria-label={`QR-код ссылки ${value}`}
      style={{ borderRadius: 14, display: "block", background: bg }}
    >
      <rect width={dim} height={dim} fill={bg} />
      {matrix.map((row, r) =>
        row.map((cell, c) =>
          cell ? <rect key={`${r}-${c}`} x={c + quiet} y={r + quiet} width={1.02} height={1.02} fill={fg} /> : null
        )
      )}
    </svg>
  );
}
