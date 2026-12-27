import { dayPart, routine } from "./life.js";
import { createFire, drawLog, hearth } from "./hearth.js";
import { createProps } from "./props.js";
import { motionURL, motions, frameAt } from "../js/ameibao.js";

// 坐标为画面百分比。脚底对齐地面，row 指向原画图集的加载占位姿势。
const actions = {
  home:     { wide: [50, 74], tall: [47, 63], row: 0, hold: 4000, clip: "idle" },
  book:     { wide: [36, 79], tall: [43, 73], row: 2, hold: 3750 },
  fridge:   { wide: [25, 65], tall: [26, 54], row: 5, hold: 3550 },
  stove:    { wide: [70, 69], tall: [62, 62], row: 3, hold: 5000, repeat: true },
  window:   { wide: [50, 61], tall: [34, 51], row: 4, hold: 5600, repeat: true },
  hearth:   { wide: [18, 65], tall: [46, 56], row: 6, hold: 4200 },
  wood:     { wide: [9, 66],  tall: [31, 57], row: 1, hold: motions.reach.ms, clip: "reach" },
  logs:     { wide: [14, 67], tall: [49, 58], row: 1, hold: motions.reach.ms, clip: "reach" },
  feed:     { wide: [21, 65], tall: [65, 56], row: 5, hold: 1250, clip: "fridge" },
  basket:   { wide: [75, 80], tall: [59, 73], row: 7, hold: 3600 },
  nap:      { wide: [49, 75], tall: [50, 64], row: 9, hold: 7400, repeat: true },
  reminder: { wide: [48, 73], tall: [48, 64], row: 11, hold: 4800, repeat: true }
};

// 只保留最近几组解码后的图像。出发时预取到达后的动作。
function motionCache(paint) {
  const images = new Map();
  return function load(name) {
    let image = images.get(name);
    if (!image) {
      image = new Image();
      image.onload = paint;
      image.src = motionURL(name);
      if (images.size >= 6) images.delete(images.keys().next().value);
    } else {
      images.delete(name);
    }
    images.set(name, image);
    return image;
  };
}

export function pose(current, elapsed, journey, waveRemaining) {
  if (waveRemaining > 0) return { name: "wave", phase: 1 - waveRemaining / motions.wave.ms };
  if (journey) {
    const name = journey.gait === "inch" ? "slide" : journey.gait;
    return { name, phase: elapsed / journey.duration * journey.cycles % 1 };
  }
  if (current === "nap") {
    if (elapsed < motions.yawn.ms) return { name: "yawn", phase: elapsed / motions.yawn.ms };
    elapsed -= motions.yawn.ms;
  }
  const action = actions[current];
  const name = action.clip || current;
  const progress = elapsed / (current === "feed" ? action.hold : motions[name].ms);
  return { name, phase: action.repeat ? progress % 1 : Math.min(progress, 1) };
}

const wideArt = { glass:[39.6,9.3,20.8,29], fire:[12.4,44], pot:[73.4,33], star:[50,8] };
const tallArt = { glass:[32.7,11.4,34.2,15.9], fire:[49.4,42], pot:[85,46], star:[50,11] };
const unit = 192;
const tau = 2 * Math.PI;
const pickupStart = 100;
const pickupDuration = 430;

// 图集单格 160 × 160。只裁掉被原画中前鳍挡住的树皮，木柴本身不画肢体。
// 每个轮廓从前鳍左缘绕过末端回到右缘，按摆臂帧复用。
const forefin = {
  forward: "M68 88 L72 111 Q82 130 101 129 C119 125 113 103 96 95Z",
  down:    "M68 92 Q65 137 89 137 Q112 132 98 100 L92 93Z",
  mid:     "M65 92 C65 108 57 134 71 136 Q100 135 96 107 L90 93Z",
  back:    "M62 92 C52 107 42 135 62 134 Q89 132 89 106 L83 92Z",
  swing:   "M63 91 Q44 104 43 119 Q45 135 73 122 Q89 114 84 101 L80 91Z",
  bend:    "M77 115 Q74 150 102 155 Q132 158 107 125 L105 114Z",
  lift:    "M65 97 Q63 139 88 143 Q108 143 100 111 L95 98Z",
  toss:    "M110 89 Q104 119 121 122 Q144 119 124 91Z"
};
const walkFin = ["forward","forward","forward","down","mid","back","swing",
  "swing","swing","back","back","mid","down","down"];
const logMasks = new Map();

function clipFirewood(ctx, name, index, x, y, scale, left) {
  let key;
  if (name === "walk") key = walkFin[index];
  if (name === "reach" && index >= 7) key = index <= 12 ? "bend" : index <= 14 ? "lift" : "back";
  if (name === "fridge" && index <= 3) key = "toss";
  if (!key) return;
  if (!logMasks.has(key)) {
    const mask = new Path2D(forefin[key]);
    mask.rect(-160, -160, 480, 480);
    logMasks.set(key, mask);
  }
  const saved = ctx.getTransform();
  ctx.translate(x,y);
  ctx.scale((left ? -1 : 1) * scale/160, scale/160);
  ctx.translate(-80, -160);
  ctx.clip(logMasks.get(key), "evenodd");
  ctx.setTransform(saved);
}

function glow(ctx, x, y, radius, color, opacity) {
  const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
  grad.addColorStop(0, color);
  grad.addColorStop(1, "transparent");
  ctx.globalAlpha = opacity;
  ctx.fillStyle = grad;
  ctx.fillRect(x-radius, y-radius, radius*2, radius*2);
  ctx.globalAlpha = 1;
}

function atmosphere(ctx, art, w, h, time, snowing, daylight, warmth) {
  const [gx, gy, gw, gh] = art.glass.map((p,i) => p * (i%2 ? h : w) / 100);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(gx, gy+gh);
  ctx.lineTo(gx, gy+gh*.43);
  ctx.bezierCurveTo(gx, gy-gh*.12, gx+gw, gy-gh*.12, gx+gw, gy+gh*.43);
  ctx.lineTo(gx+gw, gy+gh);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = "#fffcef";
  const size = Math.max(1, gw/142);
  for (let i=0; i<(snowing ? 95 : 47); i++) {
    const phase = i*4.936;
    const x = (i*.61803 + 1 + .043*Math.sin(time*.77 + phase))%1;
    const y = (i*.32583 + time*(.051 + i%7*.009))%1;
    // 窗框在雪的前面。
    if (Math.abs(x*4-Math.round(x*4))<.059 || Math.abs(y-.353)<.021 || Math.abs(y-.74)<.019) continue;
    const d = size*(.5+(i%5)*.25);
    ctx.globalAlpha = .66+.26*Math.sin(phase + time*1.7);
    ctx.fillRect(Math.round(gx+gw*x), Math.round(gy+gh*y), d, d);
  }
  ctx.restore();

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const fx=w*art.fire[0]/100, fy=h*art.fire[1]/100;
  const r=Math.min(w,h);
  const flicker=.16+.035*Math.sin(time*6)+.045*Math.sin(time*11)+.024*Math.sin(time*15);
  glow(ctx, fx, fy, r*.185, "#ff8622", flicker + warmth * .23);
  if (!daylight) {
    glow(ctx, w*art.star[0]/100, h*art.star[1]/100, r*.065, "#ffb853", .16+.10*Math.sin(time*1.9));
  } else {
    for (let i=0; i<23; i++) {
      const progress = (i*.418+time*.048)%1;
      const x = w*(.28+.27*(i*.762%1)-progress*.18)+Math.sin(i+time*.52)*r*.018;
      glow(ctx, x, h*(.28+.57*progress), r*.005, "#fff4bb", .58*Math.sin(Math.PI*progress));
    }
  }
  ctx.restore();
  const px=w*art.pot[0]/100, py=h*art.pot[1]/100;
  for(let i=0; i<9; i++) {
    const p=(time*.32+i/9)%1;
    glow(ctx,px+r*.018*Math.sin(p*6+i*.8),py-p*r*.106,r*(.009+.017*p),"#fff6dd",.25*Math.sin(p*Math.PI));
  }
}

export function startScene(stage) {
  const canvas = stage.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const drawFire = createFire();
  const loadMotion = motionCache(paint);
  const props = createProps(paint);
  const hit = stage.querySelector(".lodge-seal");
  const talk = stage.querySelector(".lodge-talk");
  const sprites = new Image();
  sprites.src = new URL("./ameibao.webp", import.meta.url).href;
  const daily = new Image();
  daily.src = new URL("./daily.webp", import.meta.url).href;
  let screen = "wide";
  let w = 0, h = 0;
  let visible = false, paused = false;
  let frame = 0, previous = 0, elapsed = 0, clock = 0;
  let current = "home", position = actions.home.wide;
  let journey = null, waving = 0, round = 0, trips = 0;
  let period = dayPart(new Date().getHours());
  let reminder = null, family = false, pendingOrder = "", plan = [];
  let speechTimer, speaking = "";
  let stokedAt = -Infinity;

  function say(text = "", duration = 3000, source = "") {
    clearTimeout(speechTimer);
    speaking = source;
    stage.classList.toggle("excited", source === "order");
    talk.textContent = text;
    talk.hidden = !text;
    if (text) speechTimer = setTimeout(() => say(), duration);
  }

  function arrive(target) {
    current = target;
    journey = null;
    position = actions[target][screen];
    elapsed = 0;
    if (target === "feed" && paused) stokedAt = clock;
    if (target === "reminder" && reminder) say(reminder.text, 4800, "reminder");
  }

  // 使用地板上的中间路径，在前景的桌子和篮子之间活动。
  function visit(target, excited = false) {
    loadMotion(actions[target].clip || target);
    if (target === "nap") loadMotion("yawn");
    const end = actions[target][screen];
    const from = position;
    const distance = Math.hypot((from[0]-end[0])*w, (from[1]-end[1])*h) / 100;
    if (paused || distance<4) {
      arrive(target);
    } else {
      const duration = Math.min(4450, Math.max(780, distance / Math.min(w*.15, h*.24)*960));
      // 每次从静止的趴姿起步，以完整的收腹、腾空、落地周期抵达。
      const gait = target === "feed" ? "walk" : excited ? "leap" : ["inch", "walk", "leap", "walk"][trips++ % 4];
      const speed = excited ? 535 : motions[gait === "inch" ? "slide" : gait].ms;
      const cycles = Math.max(1, Math.round(duration / (excited || target === "feed" ? 760 : speed)));
      journey = { from, end, duration: cycles * speed, target, gait, cycles };
    }
    elapsed = 0;
  }

  function nextStop() {
    if (!plan.length) plan = routine(period, round++, !!reminder);
    if (plan[0] === "reminder" && !reminder) plan.shift();
    visit(plan.shift());
  }

  function startRoutine() {
    plan = [];
    round = 0;
    waving = 0;
    say();
    nextStop();
    paint();
  }

  function deliverOrder() {
    if (!visible || !pendingOrder) return;
    waving = 0;
    say(pendingOrder, 4600, "order");
    pendingOrder = "";
    plan = ["fridge", "stove", "home"];
    visit("book", true);
    paint();
  }

  function update(dt) {
    clock += dt;
    if (clock < waving) return;
    elapsed += dt;
    if (journey) {
      const {from,end,duration,target,cycles,gait}=journey;
      const p=Math.min(1,elapsed/duration);
      const t=gait === "walk" ? p-.38*Math.sin(p*tau)/tau :
        p-.92*Math.sin(p*cycles*tau)/(cycles*tau);
      position = [
        from[0]+(end[0]-from[0])*t,
        from[1]+(end[1]-from[1])*t+Math.sin(p*Math.PI)*2.4
      ];
      if (p>=1) arrive(target);
    } else if (current === "wood" || current === "logs") {
      if (elapsed >= actions[current].hold) visit("feed");
    } else if (current === "feed") {
      if (elapsed >= 610 && elapsed - dt < 610) stokedAt = clock;
      if (elapsed >= actions.feed.hold) visit("hearth");
    } else if (elapsed >= (current === "nap" && period.sleepy ? 13000 :
      current === "home" && (period.sleepy || period.meal) ? 1700 : actions[current].hold)) {
      nextStop();
    }
  }

  function carryLog(x, y, scale, left, name, index) {
    const art = hearth[screen];
    const fromPile = current === "wood" || current === "logs";
    const carrying = journey?.target === "feed";
    if (!carrying && (journey || (!fromPile && current !== "feed"))) return;
    if (paused || (!carrying && !fromPile && elapsed >= 610)) return;
    const facing = left ? -1 : 1;
    const handX = x + facing * .155 * scale;
    const handY = y - .285 * scale;
    let dx = handX, dy = handY, size = .525 * scale, angle = facing * .07;
    if (carrying) {
      const turning = Math.min(1, (journey.duration - elapsed) / 150);
      dx = x + (handX - x) * turning;
    } else if (fromPile) {
      if (elapsed < pickupStart) return;
      const [px, py] = art[current];
      // 弯腰时接到木柴，起身时随前鳍抬高。弧线从身体旁绕过，避免挡脸。
      const p = Math.min(1, (elapsed - pickupStart) / pickupDuration);
      const bend = Math.max(0, 1 - ((elapsed - 550) / 365) ** 2);
      const side = x + .7 * scale;
      const startX = px * w / art.width, startY = py * h / art.height;
      dx = p < .5 ? startX + (side - startX) * Math.sin(Math.PI * p)
        : handX + (side - handX) * (1 + Math.cos(Math.PI * (2*p-1))) / 2;
      dy = startY + (handY - startY) * Math.sin(Math.PI * p / 2) + bend * p * .17 * scale;
      size *= .5 + p * .5;
    } else {
      const p = Math.max(0, (elapsed - 135) / 475);
      if (elapsed < 135) dx = x + (handX - x) * (elapsed / 135);
      // 先向炉口伸出，再抛高，木柴从鼻尖外侧经过。
      dx += (art.x * w / art.width - handX) * p - Math.sin(p * Math.PI) * scale * .36;
      dy += ((art.y - 10) * h / art.height - handY) * p ** 1.5;
      size += (53 * w / art.width - size) * p;
      angle -= Math.sin(p * Math.PI) * .45;
    }
    ctx.save();
    clipFirewood(ctx, name, index, x, y, scale, left);
    drawLog(ctx, dx, dy, size, angle);
    ctx.restore();
  }

  function paint() {
    if (!visible || !w || !h) return;
    ctx.clearRect(0,0,w,h);
    const age = (clock - stokedAt) / 1000;
    const art = hearth[screen];
    ctx.save();
    ctx.scale(w / art.width, h / art.height);
    drawFire(ctx, screen, clock / 1000, period.light, age);
    props.paint(ctx, screen, clock / 1000, paused);
    ctx.restore();
    atmosphere(ctx,screen==="tall"?tallArt:wideArt,w,h,clock/1000,current==="window",period.light, Math.max(0, 1 - age/5));
    const greeting = clock < waving;
    const walking = !!journey && !greeting;
    const { name, phase } = pose(current, elapsed, journey, waving - clock);
    const image = loadMotion(name);
    const index = frameAt(name, phase);
    const belly = name === "slide" || name === "leap";
    const left=walking ? journey.from[0]>journey.end[0] : !greeting &&
      (current==="feed" || (current==="fridge" && screen==="tall"));
    const x=position[0]*w/100, y=position[1]*h/100;
    const tall=screen==="tall";
    const depth=1+(position[1]-(tall?63:74))*.006;
    const scale=depth*(tall?Math.min(w*.302,h*.17):Math.min(w*.155,h*.27));
    const bounce = belly ? Math.max(0, 1-((phase-.54)/.31)**2)*(name === "leap" ? 3.6 : .5)
      : walking ? Math.sin(phase * Math.PI) ** 2 * .66 : 0;
    // 同尺寸逐帧，落地时收紧接触阴影。
    ctx.save();
    ctx.translate(x,y);
    ctx.scale(.37*scale, .062*scale);
    glow(ctx,0,0,1.26,"#30100b",.69-bounce*.14);
    ctx.restore();
    ctx.save();
    const originX = Math.round(x), originY = Math.round(y-scale*.038*bounce);
    // 刚从柴堆取出时木柴位于角色身后，绕到身侧后才切到前景。
    const behind = name === "reach" && elapsed < pickupStart + pickupDuration / 2;
    if (behind && !greeting) carryLog(originX, originY, scale, left, null, index);
    ctx.translate(originX, originY);
    if (left) ctx.scale(-1,1);
    if (image.naturalWidth) {
      const side = image.naturalHeight;
      ctx.drawImage(image, index * side, 0, side, side, -scale/2, -scale, scale, scale);
    } else {
      const row = greeting ? 0 : belly ? 8 : walking ? 1 : actions[current].row;
      const fallback = row >= 8 ? daily : sprites;
      if (fallback.naturalWidth) ctx.drawImage(fallback, greeting ? 3*unit : 0, row%8*unit, unit, unit, -scale/2,-scale,scale,scale);
    }
    ctx.restore();
    if (!behind && !greeting) carryLog(originX, originY, scale, left, image.naturalWidth ? name : null, index);
    const size=Math.round(scale*.78);
    Object.assign(hit.style,{left:x+"px",top:y+"px",width:size+"px",height:Math.round(.85*scale)+"px"});
    // 小海豹到家具前时，把提示牌往上移，露出脸和动作。
    stage.classList.toggle("near-fridge", position[0] < 39 && position[1] < (tall ? 58 : 73));
    stage.classList.toggle("near-stove", !tall && position[0] > 62 && position[1] < 78);
    stage.classList.toggle("checking", family && !paused && !journey && current==="fridge");
    stage.classList.toggle("holding", !!reminder && !journey && !greeting && current==="reminder");
    stage.classList.toggle("napping", name === "nap");
  }

  function resize() {
    if (!visible) return;
    w=stage.clientWidth;
    h=stage.clientHeight;
    const dpr=Math.min(2,window.devicePixelRatio||1);
    canvas.width=Math.round(w*dpr);
    canvas.height=Math.round(h*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    paint();
  }
  function animate(now) {
    if (now-previous >= 1000/30-1) {
      update(Math.min(85, now-previous));
      previous=now;
      paint();
    }
    frame=requestAnimationFrame(animate);
  }
  function sync() {
    cancelAnimationFrame(frame);
    if (visible && !paused && !document.hidden) {
      previous=performance.now();
      frame=requestAnimationFrame(animate);
    } else paint();
  }
  sprites.onload=paint;
  daily.onload=paint;
  new ResizeObserver(resize).observe(stage);
  document.addEventListener("visibilitychange",sync);
  return {
    say,
    reveal(target) {
      stage.classList.toggle("turning", target === "catalog");
      stage.classList.toggle("rocking", target === "sourcing");
      props.reveal(target);
      if (paused) paint();
    },
    layout(tall) {
      if (screen === (tall ? "tall" : "wide")) return;
      screen=tall?"tall":"wide";
      props.load(screen, period.light);
      arrive(journey?.target || current);
      resize();
    },
    display(show) {
      visible=show;
      if (show) {
        loadMotion("wave");
        loadMotion("walk");
        loadMotion("slide");
        resize();
        if (pendingOrder) deliverOrder();
        else if (current === "reminder" && !journey && reminder) say(reminder.text, 4000, "reminder");
      } else say();
      sync();
    },
    pause(stop) {
      if (stop === paused) return;
      paused=stop;
      if (paused && journey) arrive(journey.target);
      if (paused && !speaking) waving=0;
      sync();
    },
    reset() {
      say();
      round = trips = clock = waving = 0;
      stokedAt = -Infinity;
      plan = [];
      pendingOrder = "";
      reminder = null;
      family = false;
      arrive("home");
      paint();
    },
    startRoutine,
    order(text) {
      pendingOrder = text;
      if (!text && speaking === "order") say();
      deliverOrder();
    },
    life(part, nextReminder, isFamily) {
      if (part.sleepy !== period.sleepy || part.meal !== period.meal) plan = [];
      period = part;
      props.load(screen, part.light);
      family = isFamily;
      reminder = nextReminder;
      if (!reminder && (journey?.target || current) === "reminder") arrive("home");
      if (speaking === "reminder" && reminder?.text !== talk.textContent) say(reminder?.text);
      paint();
    },
    interact(target) {
      if (target==="seal") {
        waving=paused ? 0 : clock+motions.wave.ms;
        say(period.sleepy ? "哈欠……一起钻进被窝吧。" :
          period.meal ? "到饭点啦，要一起翻翻菜谱吗？" : "你回来啦！锅里还温着汤呢。");
      } else if (target === "wood" || target === "logs") {
        waving = 0;
        if (paused) {
          stokedAt = clock;
          arrive("hearth");
          say("添好柴啦，暖和多了！");
        } else {
          say("我来添块柴！", 1600);
          visit(target, true);
        }
      } else {
        waving=0;
        visit(target);
        say(target==="window"?"雪越下越大啦。":"一起烤烤火吧。");
      }
      paint();
    }
  };
}
