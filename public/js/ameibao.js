const CHEF_QUOTES = [
  "我系好围裙啦，今天谁掌勺？",
  "窗外在下雪，锅里的汤正咕嘟咕嘟。",
  "有一片刚烤好的面包，分你一半！",
  "选不出来？试试「今天吃啥」吧。",
  "我把靠窗的两个位子留给你们啦。",
  "闻到了吗？是番茄炖牛肉的香味。",
  "饭后你们去散步，我来洗碗！"
];

let quoteIdx = 0;

export function nextAmeibaoQuote() {
  quoteIdx = (quoteIdx + 1) % CHEF_QUOTES.length;
  return CHEF_QUOTES[quoteIdx];
}

// 横向透明图集。小屋和页面同用一套帧数与节奏，原始视频留在制作端。
export const motions = {
  idle:     { frames: 24, ms: 3120 },
  wave:     { frames: 24, ms: 1780 },
  walk:     { frames: 14, ms: 660 },
  slide:    { frames: 14, ms: 840 },
  leap:     { frames: 16, ms: 720 },
  book:     { frames: 24, ms: 2810 },
  stove:    { frames: 24, ms: 2500 },
  window:   { frames: 24, ms: 2800 },
  fridge:   { frames: 24, ms: 2700 },
  reach:    { frames: 18, ms: 1080 },
  hearth:   { frames: 24, ms: 3250 },
  basket:   { frames: 24, ms: 2750 },
  reminder: { frames: 24, ms: 2400 },
  yawn:     { frames: 18, ms: 1970 },
  nap:      { frames: 24, ms: 3800 },
  peek:     { frames: 24, ms: 3600 },
  roll:     { frames: 24, ms: 2100 },
  smile:    { frames: 24, ms: 2160 }
};

export function motionURL(name) {
  return new URL(`../room/bao-${name}.webp`, import.meta.url).href;
}

// phase 为一次动作的进度，单次动作停在末帧，循环由调用处控制。
export function frameAt(name, phase) {
  const n = motions[name].frames;
  return Math.max(0, Math.min(n - 1, Math.floor(phase * n)));
}

export function sealStrip(name, size = "100%") {
  const { frames, ms } = motions[name];
  return `<span class="bao-strip" aria-hidden="true" style="width:${size};--cells:${frames};--duration:${ms}ms;background-image:url('${motionURL(name)}')"></span>`;
}

export function renderAmeibao(container, mood) {
  container.innerHTML = sealStrip(mood === "bellyRoll" ? "roll" : "smile", "150px");
}
