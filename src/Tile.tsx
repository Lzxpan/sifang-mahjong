import { memo, type CSSProperties } from "react";
import { tileName, nums, honors } from "./rules";
import { themes } from "./media";
export function skinVars(i: number) {
  const [, , , , back, edge, , face] = themes[i];
  return {
    "--back": back,
    "--edge": edge,
    "--face": face,
    "--bevel": [
      "12%",
      "19%",
      "14%",
      "12%",
      "8%",
      "11%",
      "6%",
      "7%",
      "16%",
      "21%",
    ][i],
  } as CSSProperties;
}
const red = "#a11217",
  green = "#00603c",
  blue = "#0b2355";
const layouts = [
  [[30, 46]],
  [
    [20, 26],
    [40, 66],
  ],
  [
    [14, 24],
    [30, 46],
    [46, 68],
  ],
  [
    [16, 29],
    [44, 29],
    [16, 63],
    [44, 63],
  ],
  [
    [15, 20],
    [45, 20],
    [30, 46],
    [15, 72],
    [45, 72],
  ],
  [
    [16, 19],
    [44, 19],
    [16, 46],
    [44, 46],
    [16, 73],
    [44, 73],
  ],
  [
    [11, 14],
    [30, 23],
    [49, 32],
    [16, 53],
    [44, 53],
    [16, 76],
    [44, 76],
  ],
  [
    [16, 14],
    [44, 14],
    [16, 35],
    [44, 35],
    [16, 56],
    [44, 56],
    [16, 77],
    [44, 77],
  ],
  [
    [10, 20],
    [30, 20],
    [50, 20],
    [10, 46],
    [30, 46],
    [50, 46],
    [10, 72],
    [30, 72],
    [50, 72],
  ],
];
function Pattern({ num, bamboo }: { num: number; bamboo: boolean }) {
  if (bamboo && num === 1)
    return (
      <g fill={green}>
        <path d="M7 24 Q12 6 23 14 Q34 21 32 32 Q62 35 50 55 L57 79 40 63 37 77 29 56 Q9 52 20 30L19 23Z" />
        <path fill="#fff" d="M30 40Q54 37 46 57Z" />
        <circle cx="19" cy="18" r="3" fill="white" />
        <path d="M17 66H39M22 65L27 54" stroke={red} strokeWidth="4" />
      </g>
    );
  return (
    <>
      {layouts[num - 1].map(([x, y], i) => {
        const color = bamboo
          ? num % 2 && i === 0
            ? red
            : green
          : num === 1
            ? red
            : num === 2
              ? green
              : num === 3
                ? [blue, red, green][i]
                : num === 5 && i === 2
                  ? red
                  : num === 6 && i > 1
                    ? red
                    : num === 7 && i < 3
                      ? red
                      : num === 9
                        ? [green, red, blue][Math.floor(i / 3)]
                        : blue;
        const r = [22, 14, 10, 11, 10, 10, 9, 8.8, 8.5][num - 1];
        return (
          <g key={i} transform={"translate(" + x + " " + y + ")"} fill={color}>
            {bamboo ? (
              <g transform={"scale(" + Math.min(1.1, r / 11) + ")"}>
                <rect x="-5" y="-11" width="10" height="22" rx="2" />
                {[-10, 0, 10].map((k) => (
                  <rect key={k} x="-7" y={k - 2} width="14" height="4" rx="2" />
                ))}
                <path d="M-1 -8V-3M-1 3V8" stroke="white" strokeWidth="2" />
              </g>
            ) : (
              <>
                <circle
                  r={r * 0.83}
                  stroke={color}
                  strokeWidth={r * 0.3}
                  fill="none"
                />
                <circle r={r * 0.44} />
                {num === 1 && <circle r="4" fill="ivory" />}
              </>
            )}
          </g>
        );
      })}
    </>
  );
}
export const Tile = memo(function Tile({
  t,
  skin = 3,
}: {
  t: number;
  skin?: number;
}) {
  if (t < 0)
    return (
      <span className="tile back" aria-label="暗牌">
        <b>{themes[skin][6]}</b>
      </span>
    );
  return (
    <span className="tile" role="img" aria-label={tileName(t)}>
      <svg
        viewBox="0 0 60 92"
        aria-hidden="true"
        textAnchor="middle"
        fill="#171619"
      >
        {t < 9 ? (
          <>
            <text x="30" y="38" fontSize="40">
              {nums[t]}
            </text>
            <text x="30" y="81" fontSize="43" fill={red}>
              萬
            </text>
          </>
        ) : t < 27 ? (
          <Pattern num={(t % 9) + 1} bamboo={t >= 18} />
        ) : t === 33 ? (
          <rect
            x="10"
            y="14"
            width="40"
            height="64"
            fill="none"
            stroke={blue}
            strokeWidth="4"
            rx="3"
          />
        ) : t >= 34 ? (
          <>
            <text x="11" y="21" fontSize="18" fill={red}>
              {((t - 34) % 4) + 1}
            </text>
            <text x="30" y="61" fill={t >= 38 ? green : red} fontSize="45">
              {honors[t - 27]}
            </text>
            <text x="30" y="85" fill="#ad7123" fontSize="21">
              ❀
            </text>
          </>
        ) : (
          <text
            x="30"
            y="65"
            fontSize="54"
            fill={t === 31 ? red : t === 32 ? green : "#171619"}
          >
            {honors[t - 27]}
          </text>
        )}
      </svg>
    </span>
  );
});
