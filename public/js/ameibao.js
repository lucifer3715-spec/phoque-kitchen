const CHEF_QUOTES = [
  "阿咩豹系好小围裙啦，今天想翻哪道拿手菜？",
  "先把想吃的菜放进清单，主厨好提前备料～",
  "买到超棒的肉或调料，记得存进「买菜好物」频道哦！",
  "冰原海风再冷，有热腾腾的炖菜和你们在就很暖～",
  "肚子饿的时候点一点我，我帮你挑一道今日惊喜！",
  "每道做过的菜，阿咩豹都会在私有小库里好好收着。",
  "豆豆眉一挑，今天要下厨还是点一桌大菜呀？"
];

let quoteIdx = 0;
let svgUid = 0;

export function nextAmeibaoQuote() {
  quoteIdx = (quoteIdx + 1) % CHEF_QUOTES.length;
  return CHEF_QUOTES[quoteIdx];
}

function renderMuzzleSvg({ cx = 100, cy = 95, scale = 1, gradId }) {
  const dots = [
    [-11.5, -4.5, 1.45],
    [-17.5, -2.5, 1.55],
    [-21.5, 1.2, 1.45],
    [-10, 1.8, 1.45],
    [-16, 4.3, 1.65],
    [-20.2, 7.2, 1.4],
    [-10.8, 8.2, 1.45],
    [11.5, -4.5, 1.45],
    [17.5, -2.5, 1.55],
    [21.5, 1.2, 1.45],
    [10, 1.8, 1.45],
    [16, 4.3, 1.65],
    [20.2, 7.2, 1.4],
    [10.8, 8.2, 1.45]
  ];
  const dotsMarkup = dots
    .map(
      ([dx, dy, r]) =>
        `<circle cx="${dx}" cy="${dy}" r="${r}" fill="#373B42" fill-opacity="0.86"/>`
    )
    .join("");

  return `
    <g transform="translate(${cx}, ${cy}) scale(${scale})">
      <!-- Subtle warm plush transition ring -->
      <ellipse cx="0" cy="1.5" rx="28.5" ry="16" fill="#E7D6CB" fill-opacity="0.52"/>
      <!-- Chubby double-lobed peanut / omega muzzle -->
      <path
        d="M0 -11.5 C6 -15.5, 25.5 -13.5, 26.5 -0.5 C27.5 10.5, 17 15, 8 14 C4 13.5, 1.5 11.5, 0 9.5 C-1.5 11.5, -4 13.5, -8 14 C-17 15, -27.5 10.5, -26.5 -0.5 C-25.5 -13.5, -6 -15.5, 0 -11.5 Z"
        fill="url(#${gradId})"
        stroke="#7C746E"
        stroke-width="1.35"
        stroke-linejoin="round"
      />
      <!-- Whisker speckle spots -->
      ${dotsMarkup}
      <!-- Vertical philtrum + omega bottom curve -->
      <path d="M0 -3.5 L0 9.5" stroke="#363940" stroke-width="2" stroke-linecap="round"/>
      <path d="M-6.5 12.5 Q-2.2 12.8 0 9.5 Q2.2 12.8 6.5 12.5" stroke="#3E4148" stroke-width="1.8" stroke-linecap="round" fill="none"/>
      <!-- Charcoal rounded triangle nose -->
      <path
        d="M-6.6 -10.5 C-6.6 -13.6, 6.6 -13.6, 6.6 -10.5 C6.6 -6.4, 2.5 -2.8, 0 -2.8 C-2.5 -2.8, -6.6 -6.4, -6.6 -10.5 Z"
        fill="#2C2F34"
      />
      <ellipse cx="-1.8" cy="-10.6" rx="2" ry="1" fill="#6F747D" fill-opacity="0.65"/>
    </g>
  `;
}

function renderBeanEyebrows({ leftX = 76, rightX = 124, y = 66, happy = false } = {}) {
  const dy = happy ? -2.5 : 0;
  const rot = happy ? 14 : 9;
  return `
    <ellipse cx="${leftX}" cy="${y + dy}" rx="5.2" ry="3.1" transform="rotate(-${rot} ${leftX} ${y + dy})" fill="#5B524B"/>
    <ellipse cx="${rightX}" cy="${y + dy}" rx="5.2" ry="3.1" transform="rotate(${rot} ${rightX} ${y + dy})" fill="#5B524B"/>
  `;
}

function renderBaseSealSvg({ mood = "stand", size = 120, className = "" } = {}) {
  svgUid += 1;
  const uid = `amb${svgUid}`;
  const furGradId = `${uid}_fur`;
  const apronGradId = `${uid}_apron`;
  const muzzleGradId = `${uid}_muzzle`;

  const isPeek = mood === "peek";
  const isRoll = mood === "bellyRoll";
  const isHappy = mood === "happyFed" || mood === "bellyRoll" || mood === "dice";
  const isEmpty = mood === "empty";
  const isCooking = mood === "cooking";
  const isSleepy = mood === "sleepy";

  const sharedDefs = `
    <defs>
      <radialGradient id="${furGradId}" cx="46%" cy="34%" r="68%">
        <stop offset="0%" stop-color="#FDF9F4"/>
        <stop offset="72%" stop-color="#F5EDE3"/>
        <stop offset="100%" stop-color="#E5D8C9"/>
      </radialGradient>
      <linearGradient id="${apronGradId}" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#89C0E8"/>
        <stop offset="100%" stop-color="#5B97C7"/>
      </linearGradient>
      <radialGradient id="${muzzleGradId}" cx="50%" cy="30%" r="72%">
        <stop offset="0%" stop-color="#626770"/>
        <stop offset="48%" stop-color="#9297A0"/>
        <stop offset="100%" stop-color="#CBC8C4"/>
      </radialGradient>
    </defs>
  `;

  if (isPeek) {
    return `
      <svg class="ameibao-svg ameibao-mood-peek ${className}" width="${size}" height="${Math.round(size * 0.74)}" viewBox="0 0 200 148" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        ${sharedDefs}

        <!-- Floating bubbles -->
        <circle class="ameibao-bubble b1" cx="26" cy="48" r="5" fill="#DFF0FC" fill-opacity="0.85" stroke="#FFFFFF" stroke-width="1.5"/>
        <circle class="ameibao-bubble b2" cx="174" cy="36" r="4" fill="#DFF0FC" fill-opacity="0.85" stroke="#FFFFFF" stroke-width="1.4"/>
        <circle class="ameibao-bubble b3" cx="164" cy="58" r="2.6" fill="#FFFFFF" fill-opacity="0.9"/>

        <!-- Chef hat -->
        <g class="ameibao-hat" transform="rotate(-4 100 48)">
          <path d="M68 46 C56 42, 54 22, 70 18 C75 7, 94 5, 102 13 C112 5, 129 8, 132 19 C147 23, 144 43, 132 46 Z" fill="#FFFFFF" stroke="#5A4B40" stroke-width="2.8" stroke-linejoin="round"/>
          <path d="M84 21 C85 29, 85 36, 84 42 M101 17 C101 27, 101 35, 101 42 M117 21 C116 29, 116 36, 117 42" stroke="#DCE8F2" stroke-width="2" stroke-linecap="round"/>
          <rect x="68" y="41" width="64" height="14" rx="5" fill="#6BA5D4" stroke="#5A4B40" stroke-width="2.6"/>
          <circle cx="121" cy="48" r="3.4" fill="#F7C76B" stroke="#5A4B40" stroke-width="1.4"/>
        </g>

        <!-- Plump creamy head & upper body peeking over ledge -->
        <path d="M38 134 C35 84, 56 50, 100 50 C144 50, 165 84, 162 134 Z" fill="url(#${furGradId})" stroke="#5A4B40" stroke-width="3" stroke-linejoin="round"/>
        <path d="M39 95 Q32 98 37 104 M161 95 Q168 98 163 104" stroke="#5A4B40" stroke-width="2.5" stroke-linecap="round"/>

        <!-- Baby-blue apron top -->
        <path d="M72 121 L128 121 L134 139 L66 139 Z" fill="url(#${apronGradId})" stroke="#5A4B40" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M75 121 C78 111, 83 109, 86 111 M125 121 C122 111, 117 109, 114 111" stroke="#5A4B40" stroke-width="2.1" stroke-linecap="round"/>
        <path d="M100 135 C97 132, 94 130, 94 127.5 C94 126, 95.3 124.8, 96.8 124.8 C98.2 124.8, 99.3 125.7, 100 126.8 C100.7 125.7, 101.8 124.8, 103.2 124.8 C104.7 124.8, 106 126, 106 127.5 C106 130, 103 132, 100 135 Z" fill="#FFF7EE"/>

        <!-- Soft blush -->
        <ellipse cx="57" cy="92" rx="8" ry="4.5" fill="#F7A7A0" fill-opacity="0.5"/>
        <ellipse cx="143" cy="92" rx="8" ry="4.5" fill="#F7A7A0" fill-opacity="0.5"/>

        <!-- Bean eyebrows -->
        ${renderBeanEyebrows({ leftX: 75, rightX: 125, y: 67 })}

        <!-- Cute small button eyes -->
        <g class="ameibao-eyes">
          <circle cx="75" cy="79" r="5.3" fill="#2A1F1A"/>
          <circle cx="73.2" cy="77.1" r="1.9" fill="#FFFFFF"/>
          <circle cx="125" cy="79" r="5.3" fill="#2A1F1A"/>
          <circle cx="123.2" cy="77.1" r="1.9" fill="#FFFFFF"/>
        </g>

        <!-- Signature chubby gray speckled muzzle -->
        ${renderMuzzleSvg({ cx: 100, cy: 96, scale: 0.94, gradId: muzzleGradId })}

        <!-- Front flippers with gray claw marks -->
        <g class="ameibao-paw-left">
          <ellipse cx="50" cy="129" rx="16" ry="10" transform="rotate(-12 50 129)" fill="#FAF3EA" stroke="#5A4B40" stroke-width="2.8"/>
          <path d="M40 129 L44 134 M45 127.5 L49 133 M50 127 L53.5 132" stroke="#55585E" stroke-width="1.8" stroke-linecap="round"/>
        </g>
        <g class="ameibao-paw-right">
          <ellipse cx="150" cy="129" rx="16" ry="10" transform="rotate(12 150 129)" fill="#FAF3EA" stroke="#5A4B40" stroke-width="2.8"/>
          <path d="M160 129 L156 134 M155 127.5 L151 133 M150 127 L146.5 132" stroke="#55585E" stroke-width="1.8" stroke-linecap="round"/>
        </g>
      </svg>
    `;
  }

  if (isRoll) {
    return `
      <svg class="ameibao-svg ameibao-mood-roll ${className}" width="${size}" height="${size}" viewBox="0 0 220 210" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        ${sharedDefs}

        <!-- Floating hearts & sparkles -->
        <path class="ameibao-heart h1" d="M44 58 C38 51, 28 53, 28 61 C28 69, 44 77, 44 77 C44 77, 60 69, 60 61 C60 53, 50 51, 44 58 Z" fill="#F07B78"/>
        <path class="ameibao-heart h2" d="M180 48 C175 42, 166 44, 166 51 C166 58, 180 65, 180 65 C180 65, 194 58, 194 51 C194 44, 185 42, 180 48 Z" fill="#F59B95"/>
        <path class="ameibao-sparkle s1" d="M110 18 L113 26 L121 29 L113 32 L110 40 L107 32 L99 29 L107 26 Z" fill="#F6C45B"/>

        <!-- Soft floor shadow -->
        <ellipse cx="110" cy="187" rx="68" ry="11" fill="#C7B6A2" fill-opacity="0.32"/>

        <!-- Rolling seal group -->
        <g class="ameibao-roll-body">
          <!-- Tail flippers -->
          <path d="M158 145 C182 135, 194 147, 184 159 C194 166, 184 179, 162 166 Z" fill="#FAF3EA" stroke="#5A4B40" stroke-width="3" stroke-linejoin="round"/>

          <!-- Plump creamy bean body lying belly-up -->
          <path d="M46 118 C42 74, 72 50, 108 53 C136 55, 168 78, 175 116 C182 150, 152 176, 108 176 C64 176, 49 150, 46 118 Z" fill="url(#${furGradId})" stroke="#5A4B40" stroke-width="3.2" stroke-linejoin="round"/>

          <!-- Chef hat tilted cutely -->
          <g transform="rotate(-18 76 56)">
            <path d="M52 54 C41 50, 40 32, 54 29 C58 19, 75 17, 82 25 C91 18, 106 21, 108 31 C121 35, 118 51, 106 54 Z" fill="#FFFFFF" stroke="#5A4B40" stroke-width="2.8" stroke-linejoin="round"/>
            <rect x="52" y="49" width="54" height="12" rx="4.5" fill="#6BA5D4" stroke="#5A4B40" stroke-width="2.5"/>
          </g>

          <!-- Baby-blue apron wrapped across belly -->
          <path d="M77 122 C92 117, 128 117, 144 123 C150 141, 146 163, 134 169 C116 174, 94 174, 76 167 C70 153, 71 138, 77 122 Z" fill="url(#${apronGradId})" stroke="#5A4B40" stroke-width="2.8" stroke-linejoin="round"/>
          <path d="M92 143 L128 143 C129 156, 122 163, 110 163 C98 163, 91 156, 92 143 Z" fill="#EBF5FC" stroke="#5A4B40" stroke-width="2.2"/>
          <path d="M110 158 C106 154, 103 152, 103 149.2 C103 147.6, 104.3 146.4, 105.9 146.4 C107.4 146.4, 108.9 147.3, 110 148.7 C111.1 147.3, 112.6 146.4, 114.1 146.4 C115.7 146.4, 117 147.6, 117 149.2 C117 152, 114 154, 110 158 Z" fill="#F07B78"/>

          <!-- Bean eyebrows & happy ^ ^ eyes & blush -->
          ${renderBeanEyebrows({ leftX: 80, rightX: 120, y: 69, happy: true })}
          <ellipse cx="66" cy="91" rx="8" ry="4.5" fill="#F7A7A0" fill-opacity="0.6"/>
          <ellipse cx="136" cy="89" rx="8" ry="4.5" fill="#F7A7A0" fill-opacity="0.6"/>
          <path d="M75 79 Q82 71 89 79" stroke="#2A1F1A" stroke-width="3.2" stroke-linecap="round" fill="none"/>
          <path d="M112 77 Q119 69 126 77" stroke="#2A1F1A" stroke-width="3.2" stroke-linecap="round" fill="none"/>

          <!-- Signature gray muzzle -->
          ${renderMuzzleSvg({ cx: 101, cy: 96, scale: 0.9, gradId: muzzleGradId })}

          <!-- Clapping flippers with gray claw marks -->
          <g class="ameibao-flipper-l">
            <ellipse cx="55" cy="127" rx="18" ry="10.5" transform="rotate(-32 55 127)" fill="#FAF3EA" stroke="#5A4B40" stroke-width="2.8"/>
            <path d="M40 132 L45 135 M43 128 L48 131 M47 124 L52 128" stroke="#55585E" stroke-width="1.8" stroke-linecap="round"/>
          </g>
          <g class="ameibao-flipper-r">
            <ellipse cx="155" cy="123" rx="18" ry="10.5" transform="rotate(28 155 123)" fill="#FAF3EA" stroke="#5A4B40" stroke-width="2.8"/>
            <path d="M170 128 L165 131 M167 124 L162 127 M163 120 L158 124" stroke="#55585E" stroke-width="1.8" stroke-linecap="round"/>
          </g>
        </g>
      </svg>
    `;
  }

  const tilt = isEmpty ? 'transform="rotate(-5 100 105)"' : "";
  let eyesMarkup;
  if (isHappy) {
    eyesMarkup = `
      <path d="M67 79 Q76 71 85 79" stroke="#2A1F1A" stroke-width="3.2" stroke-linecap="round" fill="none"/>
      <path d="M115 79 Q124 71 133 79" stroke="#2A1F1A" stroke-width="3.2" stroke-linecap="round" fill="none"/>
    `;
  } else if (isCooking) {
    eyesMarkup = `
      <g class="ameibao-eyes">
        <circle cx="76" cy="77" r="5.2" fill="#2A1F1A"/>
        <circle cx="74.2" cy="75.2" r="1.8" fill="#FFFFFF"/>
        <circle cx="124" cy="77" r="5.2" fill="#2A1F1A"/>
        <circle cx="122.2" cy="75.2" r="1.8" fill="#FFFFFF"/>
      </g>
    `;
  } else if (isSleepy) {
    eyesMarkup = `
      <path d="M66 76 Q75 82 84 76" stroke="#2F2722" stroke-width="3" stroke-linecap="round" fill="none"/>
      <path d="M116 76 Q125 82 134 76" stroke="#2F2722" stroke-width="3" stroke-linecap="round" fill="none"/>
      <text x="152" y="64" fill="#689BC4" font-size="16" font-weight="700">Z</text>
      <text x="165" y="52" fill="#8BB7DA" font-size="12" font-weight="700">z</text>
    `;
  } else {
    // Prototype peaceful squinting eyes (stand / empty)
    eyesMarkup = `
      <path d="M65 77 Q75 79.5 84 76.5" stroke="#2F2722" stroke-width="3.2" stroke-linecap="round" fill="none"/>
      <path d="M116 76.5 Q125 79.5 135 77" stroke="#2F2722" stroke-width="3.2" stroke-linecap="round" fill="none"/>
    `;
  }

  return `
    <svg class="ameibao-svg ameibao-mood-${mood} ${className}" width="${size}" height="${size}" viewBox="0 0 200 200" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      ${sharedDefs}

      <!-- Soft ground shadow -->
      <ellipse cx="100" cy="182" rx="58" ry="10" fill="#C7B6A2" fill-opacity="0.32"/>

      <g ${tilt}>
        <!-- Little side tail fin -->
        <path d="M148 154 C169 148, 179 158, 170 167 C177 174, 167 182, 146 170 Z" fill="#FAF3EA" stroke="#5A4B40" stroke-width="2.8" stroke-linejoin="round"/>

        <!-- Super round creamy mochi-seal body -->
        <path d="M38 128 C36 74, 58 48, 100 48 C142 48, 164 74, 162 128 C160 165, 138 179, 100 179 C62 179, 40 165, 38 128 Z" fill="url(#${furGradId})" stroke="#5A4B40" stroke-width="3" stroke-linejoin="round"/>
        <!-- Cheek fluff -->
        <path d="M39 95 Q32 98 37 104 M161 95 Q168 98 163 104" stroke="#5A4B40" stroke-width="2.4" stroke-linecap="round"/>

        <!-- Chef hat -->
        <g class="ameibao-hat" transform="rotate(-4 100 43)">
          <path d="M67 45 C55 41, 53 20, 69 17 C74 6, 93 4, 101 12 C111 4, 128 7, 131 18 C146 22, 143 42, 131 45 Z" fill="#FFFFFF" stroke="#5A4B40" stroke-width="2.8" stroke-linejoin="round"/>
          <path d="M84 19 C85 27, 85 34, 84 40 M101 15 C101 25, 101 33, 101 40 M117 19 C116 27, 116 34, 117 40" stroke="#DCE8F2" stroke-width="2" stroke-linecap="round"/>
          <rect x="67" y="40" width="64" height="14" rx="5" fill="#6BA5D4" stroke="#5A4B40" stroke-width="2.6"/>
          <circle cx="121" cy="47" r="3.4" fill="#F7C76B" stroke="#5A4B40" stroke-width="1.4"/>
        </g>

        <!-- Baby-blue apron -->
        <path d="M65 125 L135 125 L142 170 C128 176, 72 176, 58 170 Z" fill="url(#${apronGradId})" stroke="#5A4B40" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M69 125 C73 114, 80 112, 84 114 M131 125 C127 114, 120 112, 116 114" stroke="#5A4B40" stroke-width="2.1" stroke-linecap="round"/>
        <path d="M84 144 L116 144 C117 156, 111 164, 100 164 C89 164, 83 156, 84 144 Z" fill="#EBF5FC" stroke="#5A4B40" stroke-width="2"/>
        <path d="M100 158 C97 155, 94 153, 94 150.5 C94 149, 95.3 147.8, 96.8 147.8 C98.2 147.8, 99.3 148.7, 100 149.8 C100.7 148.7, 101.8 147.8, 103.2 147.8 C104.7 147.8, 106 149, 106 150.5 C106 153, 103 155, 100 158 Z" fill="#F07B78"/>

        <!-- Soft blush -->
        <ellipse cx="57" cy="91" rx="8.2" ry="4.6" fill="#F7A7A0" fill-opacity="0.48"/>
        <ellipse cx="143" cy="91" rx="8.2" ry="4.6" fill="#F7A7A0" fill-opacity="0.48"/>

        <!-- Bean eyebrows -->
        ${renderBeanEyebrows({ leftX: 76, rightX: 124, y: 66, happy: isHappy })}

        <!-- Eyes -->
        ${eyesMarkup}

        <!-- Signature chubby gray speckled muzzle -->
        ${renderMuzzleSvg({ cx: 100, cy: 96, scale: 1, gradId: muzzleGradId })}

        <!-- Wooden spoon prop -->
        ${
          isCooking || mood === "stand"
            ? `
              <g class="ameibao-spoon" transform="rotate(20 152 124)">
                <rect x="150" y="106" width="5.5" height="44" rx="2.7" fill="#D59B5A" stroke="#5A4B40" stroke-width="2"/>
                <ellipse cx="152.7" cy="100" rx="9" ry="12" fill="#E3AD6D" stroke="#5A4B40" stroke-width="2.2"/>
              </g>
            `
            : ""
        }

        <!-- Bowl prop when empty or happyFed -->
        ${
          isEmpty || mood === "happyFed"
            ? `
              <g transform="translate(0, 5)">
                <path d="M74 148 L126 148 C124 166, 114 172, 100 172 C86 172, 76 166, 74 148 Z" fill="#FFF4DF" stroke="#5A4B40" stroke-width="2.4"/>
                <ellipse cx="100" cy="148" rx="26" ry="5.5" fill="${mood === "happyFed" ? "#F2A865" : "#F3E4CE"}" stroke="#5A4B40" stroke-width="2.2"/>
              </g>
            `
            : ""
        }

        <!-- Chubby flippers with 4 dark-gray claw stripes -->
        <g>
          <ellipse cx="44" cy="136" rx="16" ry="10.5" transform="rotate(-24 44 136)" fill="#FAF3EA" stroke="#5A4B40" stroke-width="2.8"/>
          <path d="M30 140 L34 142.5 M31.5 136 L35.5 138.5 M34 132.5 L38 135 M37.5 130 L41 132.5" stroke="#55585E" stroke-width="1.65" stroke-linecap="round"/>
        </g>
        <g>
          <ellipse cx="156" cy="136" rx="16" ry="10.5" transform="rotate(24 156 136)" fill="#FAF3EA" stroke="#5A4B40" stroke-width="2.8"/>
          <path d="M170 140 L166 142.5 M168.5 136 L164.5 138.5 M166 132.5 L162 135 M162.5 130 L159 132.5" stroke="#55585E" stroke-width="1.65" stroke-linecap="round"/>
        </g>
      </g>
    </svg>
  `;
}

export function renderAmeibao(container, options = {}) {
  if (!container) return;
  container.innerHTML = renderBaseSealSvg(options);
}

export function getAmeibaoSvg(options = {}) {
  return renderBaseSealSvg(options);
}
