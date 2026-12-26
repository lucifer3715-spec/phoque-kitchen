// 炉膛、柴火和添柴后的余烬。炉口用原画坐标，火苗按两像素一格绘制。
export const hearth = {
  tall: { x: 461, y: 716, width: 941, height: 1672, wood: [292, 719], logs: [465, 785] },
  wide: { x: 208, y: 436, width: 1672, height: 941, wood: [80, 482], logs: [250, 523] }
};

const colors = [
  [242, 65, 5, 86], [255, 89, 4, 184], [255, 126, 2, 238], [255, 167, 6, 255],
  [255, 200, 11, 255], [255, 226, 35, 255], [255, 243, 102, 255], [255, 255, 195, 255]
];

export function createFire() {
  const surface = document.createElement("canvas");
  surface.width = 58;
  surface.height = 50;
  const brush = surface.getContext("2d");
  const pixels = brush.createImageData(surface.width, surface.height);
  const heat = new Float32Array(surface.width);
  // 从炉栅向上输送热量。每层受不同频率的气流影响，尖端会分叉和脱离。
  function burn(time, height) {
    const { data, width, height: rows } = pixels;
    data.fill(0);
    for (let i = 0; i < width; i++) {
      heat[i] = .16 * Math.sin(i * .64 + time * 6) + .09 * Math.cos(i * 1.42 - time * 9);
    }
    for (let j = 0; j < rows; j++) {
      const y = j / (rows * height);
      if (y > 1.25) break;
      const wind = time * 8.1 - j * .39;
      const center = 28.5 + (1 + y * 3) * (Math.sin(wind * .53) + .46 * Math.cos(wind));
      const draft = .11 * Math.sin(wind) + .08 * Math.sin(wind * 1.62 + time);
      const eddy = Math.round(3 * Math.sin(wind * .65));
      for (let i = 1; i < width - 1; i++) {
        const x = Math.abs(i - center) / 26;
        const strength = 1 - y - x * (.88 + .46 * y) + draft + heat[i]
          + heat[(i + 5 + eddy) % width] * .72;
        if (strength <= .02) continue;
        const offset = ((rows - j - 1) * width + i) * 4;
        data.set(colors[Math.min(7, Math.floor(strength * 9.2))], offset);
      }
    }
    brush.putImageData(pixels, 0, 0);
  }

  return function drawFire(ctx, screen, time, daylight, age) {
    const { x, y } = hearth[screen];
    const burst = Math.max(0, 1 - age / 5);
    const flicker = .045 * Math.sin(time * 5.4) + .052 * Math.sin(time * 8.3) + .036 * Math.cos(time * 13);
    const height = (daylight ? .46 : .78) + flicker + (daylight ? .46 : .25) * burst;
    burn(time, height);
    ctx.save();
    ctx.translate(x, y);
    ctx.save();
    // 沿原画的铁架和两段木柴裁出后膛，保留前景的高光。
    const back = new Path2D("M-64 0 V-69 Q-53 -104 0 -104 Q53 -104 64 -69 V0 L47 -5 L40 -12 L32 -9 L8 -20 L3 -16 L0 -4 L-5 -17 L-10 -20 L-35 -9 L-45 -10 L-49 -4 Z");
    ctx.clip(back);
    const brick = ctx.createRadialGradient(0, -44, 4, 0, -46, 66);
    brick.addColorStop(0, "#81330e");
    brick.addColorStop(.68, "#692107ea");
    brick.addColorStop(1, "#4f130400");
    ctx.fillStyle = brick;
    ctx.fillRect(-65, -104, 130, 104);
    ctx.fillStyle = "#3f130965";
    for (let i = 0; i < 7; i++) {
      ctx.fillRect(-60, -99 + 14 * i, 120, 2);
      for (let j = -2; j < 2; j++) ctx.fillRect(j * 36 + (i % 2) * 18, -99 + 14 * i, 2, 14);
    }
    const light = ctx.createRadialGradient(0, -10, 0, 0, -12, 44 + 60 * height);
    light.addColorStop(0, "#ffff66");
    light.addColorStop(.45, "#ff7700b3");
    light.addColorStop(1, "#ed420000");
    ctx.fillStyle = light;
    ctx.fillRect(-66, -105, 132, 106);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(surface, -58, -101, 116, 102);
    ctx.restore();
    if (age < 6) {
      ctx.globalAlpha = Math.min(1, 6 - age);
      drawLog(ctx, 0, -10 + Math.min(1, age * 2) * 3, 53, -.12, true);
      ctx.globalAlpha = 1;
      // 火舌从新添的柴前面卷过。
      ctx.drawImage(surface, -36, -31, 72, 35);
    }
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 12 + burst * 22; i++) {
      const p = (time * (.52 + i % 5 * .107) + i * .382) % 1;
      const dx = Math.sin(i * 33) * 45 + Math.sin(time * 4 + i) * (3 + p * 7);
      ctx.globalAlpha = Math.sin(Math.PI * p) * .82;
      ctx.fillStyle = i % 2 ? "#ff8c27" : "#ffd348";
      ctx.fillRect(Math.round(dx), -14 - p * (60 + height * 36), 2, 2 + i % 4);
    }
    // 柴火旺起来时地板也会映亮。
    ctx.scale(1, .24);
    const bounce = ctx.createRadialGradient(0, 423, 0, 0, 423, 136);
    bounce.addColorStop(0, "#ff9b2b");
    bounce.addColorStop(1, "#ff741000");
    ctx.fillStyle = bounce;
    ctx.globalAlpha = .09 + flicker * .55 + burst * .28;
    ctx.fillRect(-136, 287, 272, 272);
    ctx.restore();
  };
}

export function drawLog(ctx, x, y, length, tilt, charred = false, grip = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.scale(length / 88, length / 88);
  ctx.fillStyle = "#481c0d";
  ctx.fillRect(-37, -14, 74, 28);
  ctx.fillStyle = charred ? "#7f2410" : "#a54c1d";
  ctx.fillRect(-37, -11, 74, 22);
  for (const [a, b, c] of [[-36,-10,54], [22,-10,16], [-7,-6,27], [-27,1,32], [11,4,20]]) {
    ctx.fillStyle = b < 0 ? "#e89841" : "#602211";
    ctx.fillRect(a,b,c,3);
  }
  for (const end of [-37, 37]) {
    for (const [r, color] of [[14,"#491b0d"],[11,"#ffcf77"],[8,"#bd6426"],[6,"#fcba57"],[3,"#a94d1a"]]) {
      ctx.beginPath();
      ctx.ellipse(end, 0, r * .7, r, 0, 0, 2 * Math.PI);
      ctx.fillStyle = color;
      ctx.fill();
    }
  }
  if (grip) {
    // 前鳍从木柴下方抱住树皮，抛出时松手。
    ctx.scale(grip, 1);
    const flipper = new Path2D("M-33 8 Q-21 18 -10 1 Q-1 -8 3 -1 Q6 10 -7 18 Q-22 27 -33 17");
    ctx.lineWidth = 3.3;
    ctx.strokeStyle = "#422536";
    ctx.fillStyle = "#fff1df";
    ctx.fill(flipper);
    ctx.stroke(flipper);
    ctx.fillStyle = "#ffcfba";
    ctx.fillRect(-19, 15, 7, 2);
  }
  ctx.restore();
}
