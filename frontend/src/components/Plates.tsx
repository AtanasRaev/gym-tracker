/** Weight plates on the end of a bar. */
export default function Plates() {
  return (
    <svg aria-hidden="true" className="plates" viewBox="0 0 320 210" fill="none">
      <defs>
        <linearGradient id="steel" x2="0" y2="1">
          <stop stopColor="#727974" />
          <stop offset=".25" stopColor="#e9e9de" />
          <stop offset=".5" stopColor="#50564d" />
          <stop offset=".8" stopColor="#202520" />
          <stop offset="1" stopColor="#849077" />
        </linearGradient>
        <linearGradient id="rim" x2="0" y2="1">
          <stop stopColor="#838b77" />
          <stop offset=".2" stopColor="#3e443c" />
          <stop offset=".6" stopColor="#131613" />
          <stop offset="1" stopColor="#373c30" />
        </linearGradient>
        <linearGradient id="face" x2=".85" y2="1">
          <stop stopColor="#4a5143" />
          <stop offset=".85" stopColor="#151812" />
        </linearGradient>
      </defs>
      <g transform="rotate(-28 160 105)">
        <path d="M-50 96h230v18H-50z" fill="url(#steel)" />
        {[113, 149, 185].map((x) => (
          <g key={x} transform={`translate(${x} 105)`}>
            <path d="M0 -92h29v184H0a48 92 0 0 1 0-184" fill="url(#rim)" stroke="#626859" />
            <ellipse cx="29" rx="49" ry="92" fill="url(#face)" stroke="#89927c" />
            <ellipse cx="29" rx="42" ry="82" stroke="#11140f" strokeWidth="4" />
            <ellipse cx="29" rx="38" ry="76" stroke="currentColor" strokeWidth="2" />
            <ellipse cx="29" rx="24" ry="46" stroke="#575e50" fill="#1e221d" strokeWidth="3" />
            <ellipse cx="29" rx="16" ry="32" fill="url(#rim)" stroke="#070a05" />
          </g>
        ))}
        <path d="M214 86h90v38h-90a10 19 0 0 1 0-38" fill="url(#steel)" />
        <ellipse cx="304" cy="105" rx="10" ry="19" fill="#2a2c28" stroke="#b6bcab" />
        <ellipse cx="304" cy="105" rx="6" ry="12" fill="#10120f" />
      </g>
    </svg>
  )
}
