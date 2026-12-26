import { createCookbook } from "./cookbook.js";

// 两套画稿的锅沿和藤篮轮廓，使用各自原图的像素坐标。
// 白天与夜晚共用轮廓，运动部分直接取当前时段的材质。
const outlines = {
  tall: {
    pot: [802, 788, 1.05, 1.13],
    basket: [636, 1155, 166, 248,
      "M10 122L-3 109L0 96L24 93L4 81L11 58L42 68L28 51L33 43L57 27L75 24L83 40L92 27L107 27L107 48L110 35L123 34L124 47 Q163 -12 198 7Q226 17 230 53L239 61L226 78Q295 60 291 120Q313 135 295 174L288 223L277 249Q233 276 141 269Q72 263 65 228L53 163Q33 133 54 116Q27 105 10 122Z M139 77 Q188 -10 209 51L202 54L190 48L167 63L159 77L149 67Z"]
  },
  wide: {
    pot: [1228, 330, 1, 1],
    basket: [1307, 550, 185, 240,
      "M-2 94L3 81L33 78L10 63L17 39L44 46L36 31L66 10L88 10L95 25L115 16L117 38L122 25L136 25L135 37Q168 -10 203 2Q231 8 239 43L253 55L245 68Q313 38 337 105Q363 113 338 151L331 207L315 236Q273 259 201 255Q113 251 77 232L55 148Q37 118 57 103Q32 91 8 108Z M147 73 Q192 -10 218 40L209 46L186 42L174 65L161 58Z"]
  }
};

function ellipse(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
  ctx.fill();
}

function liftLid(ctx, image, pot, progress, time) {
  const [x, y, sx, sy] = pot;
  const lift = 1 - (1 - Math.min(1, progress)) ** 3;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sx, sy);
  const lid = new Path2D("M-40 1 Q-39 -11 -8 -13 L-8 -16 Q-13 -24 0 -23 Q13 -24 8 -16 L6 -13 Q37 -12 40 1 Q35 9 0 8 Q-35 8 -40 1Z");
  // 用锅旁的木纹补上把手后面的空隙，在锅沿里面画汤和配菜。
  ctx.save();
  ctx.clip(lid);
  ctx.drawImage(image, x - 53, y - 29, 21, 34, -44, -27, 88, 36);
  ctx.restore();
  ellipse(ctx, 0, 1, 40, 8.8, "#6b1008");
  ellipse(ctx, 0, 0, 39, 8, "#ffb56b");
  ellipse(ctx, 0, 0, 36, 6.8, "#4d100b");
  ellipse(ctx, 0, 2, 34, 5, "#ed6c0e");
  for (let i = 0; i < 11; i++) {
    const p = i * 2.4 + time * 5;
    ellipse(ctx, 5.4 * (i - 5), 2 + Math.sin(p) * 1.8, 2.4, 1.4, ["#fff4a5","#7aaf28","#ffca34"][i%3]);
  }
  // 左沿作支点，右侧掀起，阴影与蒸汽留在锅上。
  ctx.save();
  ctx.translate(-39, 0);
  ctx.rotate(-lift * .57);
  ctx.translate(39, -lift * 2);
  ellipse(ctx, 0, 3, 39, 7, "#5b1209");
  ctx.clip(lid);
  ctx.scale(1 / sx, 1 / sy);
  ctx.drawImage(image, -x, -y);
  ctx.restore();
  for (let i = 0; i < 3; i++) {
    const p = (time * .91 + i / 3) % 1;
    ctx.globalAlpha = lift * Math.sin(p * Math.PI) * .62;
    ctx.strokeStyle = "#fff6d7";
    ctx.lineWidth = 3 + p * 3;
    ctx.lineCap = "round";
    const xx = 4 + 10 * i, yy = -4 - 41 * p;
    ctx.beginPath();
    ctx.moveTo(xx, yy);
    ctx.bezierCurveTo(xx + 12, yy - 12, xx - 11, yy - 18, xx + 4, yy - 34);
    ctx.stroke();
  }
  ctx.restore();
}

function rockBasket(ctx, image, basket, progress) {
  const [x, y, cx, cy, edge] = basket;
  const shape = new Path2D(edge);
  const wave = Math.sin(progress * Math.PI);
  const turn = -Math.sin(progress * 2 * Math.PI) * .093 * (1 - progress * .52);
  const rise = (wave ** 2) * 22;
  ctx.save();
  ctx.translate(x, y);
  // 篮子起跳，露出原来被挡住的地板和凳面。
  ctx.save();
  ctx.clip(shape, "evenodd");
  ctx.drawImage(image, x - 122, y, 114, cy + 32, -5, 0, 367, cy + 32);
  const wood = ctx.createLinearGradient(0, cy - 30, 0, cy + 22);
  for (const [p, c] of [[0,"#ac561d"],[.65,"#8f4018"],[.96,"#693218"],[1,"#b25818"]]) wood.addColorStop(p,c);
  ellipse(ctx, cx, cy + 5, cx - 38, 34, wood);
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? "#eb943b5c" : "#551c1177";
    ctx.fillRect(cx - 98 + i % 3 * 16, cy - 21 + i * 6, 172, 1.5);
  }
  ellipse(ctx, cx, cy + 3, cx - 59 + wave * 9, 14, "#3615068a");
  ctx.restore();
  ctx.translate(cx, cy - rise);
  ctx.rotate(turn);
  ctx.scale(1 + .027 * Math.sin(progress * Math.PI * 4), 1 - .042 * Math.sin(progress * Math.PI * 4));
  ctx.translate(-cx, -cy);
  ctx.clip(shape, "evenodd");
  ctx.drawImage(image, -x, -y);
  ctx.restore();
}

export function createProps(repaint) {
  const drawBook = createCookbook(repaint);
  const image = new Image();
  image.onload = repaint;
  let source, name, start;
  return {
    load(screen, day) {
      const next = day ? "morning-" + screen : screen === "wide" ? "lodge" : "lodge-tall";
      if (next !== source) {
        source = next;
        image.src = new URL("./" + next + ".webp", import.meta.url).href;
      }
    },
    reveal(target) {
      name = target;
      start = performance.now();
    },
    paint(ctx, screen, time, paused) {
      const elapsed = name ? performance.now() - start : 0;
      drawBook(ctx, screen, name === "catalog" ? Math.min(1, elapsed / 530) : 0);
      if (!name) return;
      const art = outlines[screen];
      if (!image.naturalWidth || !image.complete) return;
      if (name === "wishlist") rockBasket(ctx, image, art.basket, Math.min(1, elapsed / 480));
      if (name === "stove") liftLid(ctx, image, art.pot, paused ? 1 : elapsed / 380, time);
    }
  };
}
