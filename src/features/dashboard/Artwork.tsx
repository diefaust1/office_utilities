// Decorative paper illustrations share the same scale and palette in both themes.
export function Artwork({ pdf }: { pdf: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 320 150"
      className="h-40 w-full"
      fill="none"
    >
      <ellipse cx="160" cy="130" rx="93" ry="7" fill="#192d31" opacity=".1" />
      <g
        stroke="#253d40"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        {pdf ? (
          <>
            <g transform="rotate(-16 150 82)">
              <rect
                x="105"
                y="24"
                width="72"
                height="96"
                rx="5"
                fill="#fa906c"
              />
              <path d="M117 42h40m-40 9h30" />
            </g>
            <g transform="rotate(13 174 75)">
              <rect
                x="145"
                y="22"
                width="72"
                height="100"
                rx="5"
                fill="#ffca7e"
              />
              <path d="M154 37h50m-50 9h37" />
            </g>
            <path d="M126 32h52l20 20v77h-72z" fill="#fffdf5" />
            <path d="M178 32v20h20" fill="#ffcbb8" />
            <path d="M139 102h45m-45 9h30" />
            <rect x="114" y="64" width="59" height="26" rx="4" fill="#bb432d" />
            <text
              x="143"
              y="82"
              textAnchor="middle"
              fill="white"
              stroke="none"
              fontWeight="bold"
              fontSize="15"
            >
              PDF
            </text>
            <path d="M73 80V52h17m-7-7 7 7-7 7m164 12v28h-17m7-7-7 7 7 7" />
          </>
        ) : (
          <>
            <g transform="rotate(-7 156 75)">
              <rect
                x="111"
                y="20"
                width="91"
                height="112"
                rx="7"
                fill="#60b6a2"
              />
              <rect x="119" y="30" width="75" height="94" fill="#fffdf5" />
              <rect
                x="136"
                y="14"
                width="42"
                height="21"
                rx="6"
                fill="#ffcf83"
              />
              <path d="M132 50h47m-47 8h29m-29 12h49v39h-49zM132 83h49m-49 13h49m-16-26v39" />
            </g>
            <g transform="rotate(23 222 80)">
              <path d="M216 39h13v72l-6 15-7-15z" fill="#ffc96b" />
              <path d="M216 51h13m-13 60h13m-7-60v60" />
              <path d="M216 39v-7h13v7z" fill="#fe9472" />
            </g>
            <circle cx="102" cy="89" r="18" fill="#166757" />
            <path d="m93 89 6 6 12-13" stroke="white" strokeWidth="3" />
          </>
        )}
        <path d="M256 33v12m-6-6h12M68 106v10m-5-5h10" />
      </g>
    </svg>
  );
}
